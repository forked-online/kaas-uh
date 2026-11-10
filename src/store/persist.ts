import { emptyState } from '../domain/ledger'
import {
  COLLECTIONS, isRecord, LIST_NAMES, listFromRows, META_NAMES, metaFromRows, migrateRows, MIGRATIONS, schemaVersion, storedVersion, versionRow, type Migration, type Row,
} from '../domain/schema'
import type { AppState, UpgradeReport } from '../domain/types'

export type { UpgradeReport }

export type { Row }
export interface Diff {
  puts: Row[]
  deletes: { collection: string; id: string }[]
}
export interface Db {
  load(): Promise<Row[]>
  apply(diff: Diff): Promise<void>
}

export function stateToRows(s: AppState): Row[] {
  return [
    ...LIST_NAMES.flatMap((collection) => s[collection].map((item) => ({ collection, id: item.id, json: JSON.stringify(item) }))),
    ...META_NAMES.map((id) => ({ collection: 'meta', id, json: JSON.stringify(s[id]) })),
  ]
}

export function rowsToState(rows: Row[]): AppState {
  const fresh = emptyState()
  return Object.fromEntries([
    ...LIST_NAMES.map((name) => {
      const saved = listFromRows(rows, name)
      const defaults: { id: string }[] = fresh[name]
      const defaultIds = new Set(defaults.map((x) => x.id))
      // Defaults are only saved once edited, so a partial set must merge back over them.
      return [name, [...defaults.map((x) => saved.find((y) => y.id === x.id) ?? x), ...saved.filter((x) => !defaultIds.has(x.id))]]
    }),
    ...META_NAMES.map((name) => [name, { ...fresh[name], ...metaFromRows(rows, name) }]),
  ]) as unknown as AppState
}

const rowKey = (r: { collection: string; id: string }) => `${r.collection}/${r.id}`

function diffRows(before: Row[], after: Row[]): Diff {
  const old = new Map(before.map((r) => [rowKey(r), r.json]))
  const kept = new Set(after.map(rowKey))
  return {
    puts: after.filter((r) => old.get(rowKey(r)) !== r.json),
    deletes: before.filter((r) => !kept.has(rowKey(r))).map(({ collection, id }) => ({ collection, id })),
  }
}

function reportOf(diff: Diff, from: number, to: number, at: number): UpgradeReport {
  const changed: Record<string, number> = {}
  for (const r of [...diff.puts, ...diff.deletes]) {
    if (r.collection === 'meta' && r.id === versionRow(to).id) continue
    const name = r.collection === 'meta' ? r.id : r.collection
    const key = Object.hasOwn(COLLECTIONS, name) ? name : 'other'
    changed[key] = (changed[key] ?? 0) + 1
  }
  return { from, to, at, changed }
}

/** Snapshots: what the app looks like to the user, stamped with this schema so a restore isn't migrated a second time. */
export const snapshotRows = (s: AppState): Row[] => [...stateToRows(s), versionRow(schemaVersion())]

export interface LoadSafety {
  snapshots: Snapshots
  now(): number
  onUpgraded(report: UpgradeReport): void
}

/**
 * Reads, and upgrades the stored rows if needed. Any failure before `apply` leaves them untouched.
 * With `safety`, a real migration first keeps a copy of the stored rows, and refuses to run if it can't.
 */
export async function loadState(db: Db, migrations: readonly Migration[] = MIGRATIONS, onStampFailed?: (cause: unknown) => void, safety?: LoadSafety): Promise<AppState> {
  const stored = await db.load()
  const rows = migrateRows(stored, migrations)
  const state = rowsToState(rows)
  const diff = diffRows(stored, rows)
  const from = storedVersion(stored)
  const to = schemaVersion(migrations)
  // Only the stamp changes for an empty database, or when the version is already current.
  const upgrading = from < to && stored.length > 0
  let at = 0
  if (safety && upgrading) {
    at = safety.now()
    await safety.snapshots.takeSnapshot(stored, 'upgrade', at)
  }
  if (diff.puts.length > 0 || diff.deletes.length > 0) {
    try {
      await db.apply(diff)
    } catch (cause) {
      // At schema 1 the write is only the stamp, and a missing stamp already reads as 1, so the data is still safe to open.
      if (!onStampFailed || schemaVersion(migrations) > 1) throw cause
      onStampFailed(cause)
    }
  }
  if (safety && upgrading) safety.onUpgraded(reportOf(diff, from, to, at))
  return state
}

export const MAX_SNAPSHOTS = 3
export type SnapshotReason = 'upgrade' | 'replace'
export interface SnapshotInfo {
  id: string
  at: number
  reason: SnapshotReason
  /** The schema the copied rows are at. */
  schema: number
  count: number
}
/** Copies of every stored row, kept beside them. Only the newest MAX_SNAPSHOTS stay. */
export interface Snapshots {
  takeSnapshot(rows: Row[], reason: SnapshotReason, at: number): Promise<void>
  listSnapshots(): Promise<SnapshotInfo[]>
  /** Replaces every stored row with the copy's, in one write. The caller reloads afterwards. */
  restoreSnapshot(id: string): Promise<void>
}

export const snapshotInfo = (id: string, rows: Row[], reason: SnapshotReason, at: number): SnapshotInfo => ({ id, at, reason, schema: storedVersion(rows), count: rows.filter((r) => !(r.collection === 'meta' && r.id === versionRow(1).id)).length })
export const newestFirst = (a: SnapshotInfo, b: SnapshotInfo) => b.at - a.at || b.id.localeCompare(a.id)
export const NO_SNAPSHOT = 'That saved copy is no longer kept.'

/** Rows come back from storage as text, so check their shape before trusting them as a restore. */
export function parseSnapshotRows(json: string): Row[] {
  const value: unknown = JSON.parse(json)
  if (!Array.isArray(value) || !value.every((r: unknown) => isRecord(r) && typeof r.collection === 'string' && typeof r.id === 'string' && typeof r.json === 'string')) {
    throw new Error('That saved copy is damaged.')
  }
  return value as Row[]
}

export function diffState(prev: AppState, next: AppState): Diff {
  const diff: Diff = { puts: [], deletes: [] }
  for (const collection of LIST_NAMES) {
    if (prev[collection] === next[collection]) continue
    const before = new Map<string, unknown>(prev[collection].map((x) => [x.id, x]))
    const nextIds = new Set<string>()
    for (const item of next[collection]) {
      nextIds.add(item.id)
      if (before.get(item.id) !== item) diff.puts.push({ collection, id: item.id, json: JSON.stringify(item) })
    }
    for (const id of before.keys()) if (!nextIds.has(id)) diff.deletes.push({ collection, id })
  }
  for (const id of META_NAMES) {
    if (prev[id] !== next[id]) diff.puts.push({ collection: 'meta', id, json: JSON.stringify(next[id]) })
  }
  return diff
}

/** Serializes writes, so they reach the database in the order they happened. */
export class Writer {
  private queue: Promise<void> = Promise.resolve()
  private unsaved: Diff[] = []

  constructor(
    private readonly db: Db,
    private readonly onError: (cause: unknown) => void,
  ) {}

  save(prev: AppState, next: AppState) {
    const diff = diffState(prev, next)
    if (diff.puts.length === 0 && diff.deletes.length === 0) return
    this.unsaved.push(diff)
    this.queue = this.queue.then(() => this.drain())
  }

  private async drain() {
    try {
      while (this.unsaved[0]) {
        await this.db.apply(this.unsaved[0])
        this.unsaved.shift()
      }
    } catch (cause) {
      this.onError(cause)
    }
  }

  flush() {
    return this.queue
  }
}

export class MemoryDb implements Db, Snapshots {
  rows = new Map<string, Row>()
  fail = false
  failSnapshots = false
  saved = new Map<string, { info: SnapshotInfo; rows: Row[] }>()
  private nextId = 1

  async takeSnapshot(rows: Row[], reason: SnapshotReason, at: number) {
    if (this.failSnapshots) throw new Error('copy failed')
    const id = `snap-${this.nextId++}`
    this.saved.set(id, { info: snapshotInfo(id, rows, reason, at), rows: rows.map((r) => ({ ...r })) })
    for (const old of [...this.saved.values()].map((x) => x.info).sort(newestFirst).slice(MAX_SNAPSHOTS)) this.saved.delete(old.id)
  }

  async listSnapshots() {
    return [...this.saved.values()].map((x) => x.info).sort(newestFirst)
  }

  async restoreSnapshot(id: string) {
    const copy = this.saved.get(id)
    if (!copy) throw new Error(NO_SNAPSHOT)
    this.rows = new Map(copy.rows.map((r) => [`${r.collection}/${r.id}`, { ...r }]))
  }

  async load() {
    return [...this.rows.values()]
  }

  async apply(diff: Diff) {
    if (this.fail) throw new Error('write failed')
    for (const r of diff.puts) this.rows.set(`${r.collection}/${r.id}`, r)
    for (const r of diff.deletes) this.rows.delete(`${r.collection}/${r.id}`)
  }
}
