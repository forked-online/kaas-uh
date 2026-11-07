import { emptyState } from '../domain/ledger'
import type { AppState, Category } from '../domain/types'

export interface Row {
  collection: string
  id: string
  json: string
}
export interface Diff {
  puts: Row[]
  deletes: { collection: string; id: string }[]
}
export interface Db {
  load(): Promise<Row[]>
  apply(diff: Diff): Promise<void>
}

const LISTS = ['txns', 'subs', 'debts', 'messages', 'categories'] as const
const META = ['rules', 'settings'] as const

export function stateToRows(s: AppState): Row[] {
  return [
    ...LISTS.flatMap((collection) => s[collection].map((item) => ({ collection, id: item.id, json: JSON.stringify(item) }))),
    ...META.map((id) => ({ collection: 'meta', id, json: JSON.stringify(s[id]) })),
  ]
}

export function rowsToState(rows: Row[]): AppState {
  const fresh = emptyState()
  if (rows.length === 0) return fresh
  const list = <T>(collection: string) => rows.filter((r) => r.collection === collection).map((r) => JSON.parse(r.json) as T)
  const meta = <T>(id: string, fallback: T): T => {
    const row = rows.find((r) => r.collection === 'meta' && r.id === id)
    return row ? (JSON.parse(row.json) as T) : fallback
  }
  const saved = list<Category>('categories')
  const defaultIds = new Set(fresh.categories.map((c) => c.id))
  return {
    txns: list('txns'),
    subs: list('subs'),
    debts: list('debts'),
    messages: list('messages'),
    // Defaults are only saved once edited, so a partial set must merge back over them.
    categories: [
      ...fresh.categories.map((c) => saved.find((x) => x.id === c.id) ?? c),
      ...saved.filter((c) => !defaultIds.has(c.id)),
    ],
    rules: meta('rules', fresh.rules),
    settings: { ...fresh.settings, ...meta('settings', fresh.settings) },
  }
}

export function diffState(prev: AppState, next: AppState): Diff {
  const diff: Diff = { puts: [], deletes: [] }
  for (const collection of LISTS) {
    if (prev[collection] === next[collection]) continue
    const before = new Map<string, unknown>(prev[collection].map((x) => [x.id, x]))
    const nextIds = new Set<string>()
    for (const item of next[collection]) {
      nextIds.add(item.id)
      if (before.get(item.id) !== item) diff.puts.push({ collection, id: item.id, json: JSON.stringify(item) })
    }
    for (const id of before.keys()) if (!nextIds.has(id)) diff.deletes.push({ collection, id })
  }
  for (const id of META) {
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
