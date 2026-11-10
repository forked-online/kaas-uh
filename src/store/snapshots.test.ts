import { describe, expect, it } from 'vitest'
import { addManualTxn, emptyState } from '../domain/ledger'
import { schemaVersion, type Migration, type Row } from '../domain/schema'
import { loadState, MemoryDb, MAX_SNAPSHOTS, snapshotRows, type UpgradeReport } from './persist'

// Invented values only.
const TXN = { id: 't-1', type: 'out', amount: 12500, categoryId: 'food', payee: 'Invented Tea Stall', note: 'chai', date: '2026-01-15', source: 'manual' }
const row = (collection: string, value: { id: string }): Row => ({ collection, id: value.id, json: JSON.stringify(value) })
const stamp = (version: number): Row => ({ collection: 'meta', id: 'schemaVersion', json: String(version) })
const v1Rows = (): Row[] => [row('txns', TXN), { collection: 'meta', id: 'settings', json: '{"onboarded":true}' }]
const dbWith = (rows: Row[]) => {
  const db = new MemoryDb()
  for (const r of rows) db.rows.set(`${r.collection}/${r.id}`, r)
  return db
}
const noteAll: Migration = (rows) => rows.map((r) => (r.collection === 'txns' ? { ...r, json: JSON.stringify({ ...(JSON.parse(r.json) as object), note: 'migrated' }) } : r))
const safety = (db: MemoryDb) => {
  const reports: UpgradeReport[] = []
  return { reports, options: { snapshots: db, now: () => 1_000, onUpgraded: (r: UpgradeReport) => reports.push(r) } }
}

describe('copy before a migration', () => {
  it('keeps the exact stored rows before a real migration writes, and reports what changed', async () => {
    const db = dbWith(v1Rows())
    const { reports, options } = safety(db)
    await loadState(db, [noteAll], undefined, options)
    const [copy] = await db.listSnapshots()
    expect(copy).toMatchObject({ reason: 'upgrade', at: 1_000, schema: 1, count: 2 })
    expect(reports).toEqual([{ from: 1, to: 2, at: 1_000, changed: { txns: 1 } }])
    await db.restoreSnapshot(copy!.id)
    expect([...db.rows.values()]).toEqual(v1Rows())
  })

  it('takes no copy and gives no report when nothing needs migrating', async () => {
    const db = dbWith([...v1Rows(), stamp(2)])
    const { reports, options } = safety(db)
    await loadState(db, [noteAll], undefined, options)
    expect(await db.listSnapshots()).toEqual([])
    expect(reports).toEqual([])
  })

  it('takes no copy of an empty database or a stamp-only write', async () => {
    const empty = new MemoryDb()
    const first = safety(empty)
    await loadState(empty, [noteAll], undefined, first.options)
    expect(await empty.listSnapshots()).toEqual([])
    expect(first.reports).toEqual([])

    const v1 = dbWith(v1Rows())
    const second = safety(v1)
    await loadState(v1, [], undefined, second.options)
    expect(await v1.listSnapshots()).toEqual([])
    expect(second.reports).toEqual([])
  })

  it('keeps the copy when the migration write fails, and the rows stay untouched', async () => {
    const db = dbWith(v1Rows())
    db.fail = true
    const { reports, options } = safety(db)
    await expect(loadState(db, [noteAll], undefined, options)).rejects.toThrow('write failed')
    expect([...db.rows.values()]).toEqual(v1Rows())
    expect(await db.listSnapshots()).toHaveLength(1)
    expect(reports).toEqual([])
  })

  it('never migrates when the copy cannot be kept', async () => {
    const db = dbWith(v1Rows())
    db.failSnapshots = true
    const { options } = safety(db)
    await expect(loadState(db, [noteAll], undefined, options)).rejects.toThrow('copy failed')
    expect([...db.rows.values()]).toEqual(v1Rows())
  })

  it('never takes a copy when a migration itself throws', async () => {
    const db = dbWith(v1Rows())
    const { options } = safety(db)
    const boom: Migration = () => {
      throw new Error('migration failed')
    }
    await expect(loadState(db, [boom], undefined, options)).rejects.toThrow('migration failed')
    expect(await db.listSnapshots()).toEqual([])
  })
})

describe('saved copies', () => {
  it(`keeps only the newest ${MAX_SNAPSHOTS}`, async () => {
    const db = new MemoryDb()
    for (let at = 1; at <= MAX_SNAPSHOTS + 2; at++) await db.takeSnapshot([row('txns', { ...TXN, id: `t-${at}` })], 'replace', at)
    const list = await db.listSnapshots()
    expect(list.map((x) => x.at)).toEqual([5, 4, 3])
  })

  it('restores a copy of the app state at the current schema, so it is never migrated twice', async () => {
    const db = new MemoryDb()
    const before = addManualTxn(emptyState(), { type: 'out', amount: 100, categoryId: 'food', payee: 'a', note: '', date: '2026-11-07' })
    const rows = snapshotRows(before)
    expect(rows).toContainEqual(stamp(schemaVersion()))
    await db.takeSnapshot(rows, 'replace', 1)
    await db.apply({ puts: [], deletes: [...db.rows.values()] })
    await db.restoreSnapshot((await db.listSnapshots())[0]!.id)
    expect(await loadState(db)).toEqual(before)
  })

  it('refuses an unknown copy and changes nothing', async () => {
    const db = dbWith(v1Rows())
    await expect(db.restoreSnapshot('missing')).rejects.toThrow('no longer kept')
    expect([...db.rows.values()]).toEqual(v1Rows())
  })
})
