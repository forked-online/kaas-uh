import { MAX_SNAPSHOTS, newestFirst, NO_SNAPSHOT, parseSnapshotRows, snapshotInfo, type Db, type Diff, type Row, type SnapshotInfo, type SnapshotReason, type Snapshots } from './persist'

const KEY = 'kaasu-dev-db'
const SNAPSHOTS_KEY = 'kaasu-dev-snapshots'

type Saved = { info: SnapshotInfo; json: string }
const readSaved = () => JSON.parse(localStorage.getItem(SNAPSHOTS_KEY) ?? '[]') as Saved[]

/** Browser development only. The app itself stores data in SQLite. */
export const localDb: Db & Snapshots = {
  async load() {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Row[]
  },
  async apply(diff: Diff) {
    const rows = new Map((JSON.parse(localStorage.getItem(KEY) ?? '[]') as Row[]).map((r) => [`${r.collection}/${r.id}`, r]))
    for (const r of diff.puts) rows.set(`${r.collection}/${r.id}`, r)
    for (const r of diff.deletes) rows.delete(`${r.collection}/${r.id}`)
    localStorage.setItem(KEY, JSON.stringify([...rows.values()]))
  },
  async takeSnapshot(rows: Row[], reason: SnapshotReason, at: number) {
    const saved = [...readSaved(), { info: snapshotInfo(crypto.randomUUID(), rows, reason, at), json: JSON.stringify(rows) }]
    localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(saved.sort((a, b) => newestFirst(a.info, b.info)).slice(0, MAX_SNAPSHOTS)))
  },
  async listSnapshots() {
    return readSaved().map((x) => x.info).sort(newestFirst)
  },
  async restoreSnapshot(id: string) {
    const copy = readSaved().find((x) => x.info.id === id)
    if (!copy) throw new Error(NO_SNAPSHOT)
    localStorage.setItem(KEY, JSON.stringify(parseSnapshotRows(copy.json)))
  },
}
