import type { Db, Diff, Row } from './persist'

const KEY = 'kaasu-dev-db'

/** Browser development only. The app itself stores data in SQLite. */
export const localDb: Db = {
  async load() {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Row[]
  },
  async apply(diff: Diff) {
    const rows = new Map((JSON.parse(localStorage.getItem(KEY) ?? '[]') as Row[]).map((r) => [`${r.collection}/${r.id}`, r]))
    for (const r of diff.puts) rows.set(`${r.collection}/${r.id}`, r)
    for (const r of diff.deletes) rows.delete(`${r.collection}/${r.id}`)
    localStorage.setItem(KEY, JSON.stringify([...rows.values()]))
  },
}
