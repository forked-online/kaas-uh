import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite'
import type { Db, Diff, Row } from './persist'

const NAME = 'kaasu'

export async function openSqliteDb(): Promise<Db> {
  const sqlite = new SQLiteConnection(CapacitorSQLite)
  const exists = (await sqlite.isConnection(NAME, false)).result
  const connection: SQLiteDBConnection = exists
    ? await sqlite.retrieveConnection(NAME, false)
    : await sqlite.createConnection(NAME, false, 'no-encryption', 1, false)
  if (!(await connection.isDBOpen()).result) await connection.open()
  await connection.execute(
    'CREATE TABLE IF NOT EXISTS records (collection TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (collection, id));',
  )

  return {
    async load() {
      const result = await connection.query('SELECT collection, id, json FROM records;')
      return (result.values ?? []) as Row[]
    },
    async apply(diff: Diff) {
      await connection.executeSet(
        [
          ...diff.puts.map((r) => ({
            statement: 'INSERT OR REPLACE INTO records (collection, id, json) VALUES (?, ?, ?);',
            values: [r.collection, r.id, r.json],
          })),
          ...diff.deletes.map((r) => ({
            statement: 'DELETE FROM records WHERE collection = ? AND id = ?;',
            values: [r.collection, r.id],
          })),
        ],
        true,
      )
    },
  }
}
