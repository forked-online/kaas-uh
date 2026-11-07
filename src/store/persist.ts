import { emptyState } from '../domain/ledger'
import { LIST_NAMES, listFromRows, META_NAMES, metaFromRows, migrateRows, MIGRATIONS, schemaVersion, type Migration, type Row } from '../domain/schema'
import type { AppState } from '../domain/types'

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

/** Reads, and upgrades the stored rows if needed. Any failure before `apply` leaves them untouched. */
export async function loadState(db: Db, migrations: readonly Migration[] = MIGRATIONS, onStampFailed?: (cause: unknown) => void): Promise<AppState> {
  const stored = await db.load()
  const rows = migrateRows(stored, migrations)
  const state = rowsToState(rows)
  const diff = diffRows(stored, rows)
  if (diff.puts.length > 0 || diff.deletes.length > 0) {
    try {
      await db.apply(diff)
    } catch (cause) {
      // At schema 1 the write is only the stamp, and a missing stamp already reads as 1, so the data is still safe to open.
      if (!onStampFailed || schemaVersion(migrations) > 1) throw cause
      onStampFailed(cause)
    }
  }
  return state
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

export class MemoryDb implements Db {
  rows = new Map<string, Row>()
  fail = false

  async load() {
    return [...this.rows.values()]
  }

  async apply(diff: Diff) {
    if (this.fail) throw new Error('write failed')
    for (const r of diff.puts) this.rows.set(`${r.collection}/${r.id}`, r)
    for (const r of diff.deletes) this.rows.delete(`${r.collection}/${r.id}`)
  }
}
