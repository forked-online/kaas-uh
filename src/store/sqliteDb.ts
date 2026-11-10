import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite'
import { MAX_SNAPSHOTS, NO_SNAPSHOT, parseSnapshotRows, snapshotInfo, type Db, type Diff, type Row, type SnapshotInfo, type SnapshotReason, type Snapshots } from './persist'

const NAME = 'kaasu'

export async function openSqliteDb(): Promise<Db & Snapshots> {
  const sqlite = new SQLiteConnection(CapacitorSQLite)
  const exists = (await sqlite.isConnection(NAME, false)).result
  const connection: SQLiteDBConnection = exists
    ? await sqlite.retrieveConnection(NAME, false)
    : await sqlite.createConnection(NAME, false, 'no-encryption', 1, false)
  if (!(await connection.isDBOpen()).result) await connection.open()
  await connection.execute(
    'CREATE TABLE IF NOT EXISTS records (collection TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (collection, id));',
  )
  await connection.execute(
    'CREATE TABLE IF NOT EXISTS snapshots (id TEXT PRIMARY KEY, at INTEGER NOT NULL, reason TEXT NOT NULL, schema_version INTEGER NOT NULL, row_count INTEGER NOT NULL, json TEXT NOT NULL);',
  )
  const insert = (r: Row) => ({ statement: 'INSERT OR REPLACE INTO records (collection, id, json) VALUES (?, ?, ?);', values: [r.collection, r.id, r.json] })

  return {
    async load() {
      const result = await connection.query('SELECT collection, id, json FROM records;')
      return (result.values ?? []) as Row[]
    },
    async apply(diff: Diff) {
      await connection.executeSet(
        [
          ...diff.puts.map(insert),
          ...diff.deletes.map((r) => ({
            statement: 'DELETE FROM records WHERE collection = ? AND id = ?;',
            values: [r.collection, r.id],
          })),
        ],
        true,
      )
    },
    async takeSnapshot(rows: Row[], reason: SnapshotReason, at: number) {
      const info = snapshotInfo(crypto.randomUUID(), rows, reason, at)
      await connection.executeSet(
        [
          { statement: 'INSERT INTO snapshots (id, at, reason, schema_version, row_count, json) VALUES (?, ?, ?, ?, ?, ?);', values: [info.id, info.at, info.reason, info.schema, info.count, JSON.stringify(rows)] },
          { statement: 'DELETE FROM snapshots WHERE id NOT IN (SELECT id FROM snapshots ORDER BY at DESC, id DESC LIMIT ?);', values: [MAX_SNAPSHOTS] },
        ],
        true,
      )
    },
    async listSnapshots() {
      const result = await connection.query('SELECT id, at, reason, schema_version AS schema, row_count AS count FROM snapshots ORDER BY at DESC, id DESC;')
      return (result.values ?? []) as SnapshotInfo[]
    },
    async restoreSnapshot(id: string) {
      const result = await connection.query('SELECT json FROM snapshots WHERE id = ?;', [id])
      const json = (result.values?.[0] as { json?: unknown } | undefined)?.json
      if (typeof json !== 'string') throw new Error(NO_SNAPSHOT)
      await connection.executeSet([{ statement: 'DELETE FROM records;', values: [] }, ...parseSnapshotRows(json).map(insert)], true)
    },
  }
}
