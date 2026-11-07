import { describe, expect, it } from 'vitest'
import { addCategory, addManualTxn, emptyState, deleteTxn, setBudget } from '../domain/ledger'
import { diffState, MemoryDb, rowsToState, stateToRows, Writer } from './persist'

const add = (s = emptyState()) => addManualTxn(s, { type: 'out', amount: 100, categoryId: 'food', payee: 'a', note: '', date: '2026-11-07' })

describe('persistence', () => {
  it('round-trips a whole state through rows', () => {
    const s = add()
    expect(rowsToState(stateToRows(s))).toEqual(s)
  })

  it('returns a fresh state from an empty database', () => {
    expect(rowsToState([])).toEqual(emptyState())
  })

  it('writes only what changed', () => {
    const a = add()
    const b = add(a)
    const diff = diffState(a, b)
    expect(diff.puts).toHaveLength(1)
    expect(diff.puts[0]?.collection).toBe('txns')
    expect(diff.deletes).toEqual([])
  })

  it('deletes removed records', () => {
    const a = add()
    const diff = diffState(a, deleteTxn(a, a.txns[0]!.id))
    expect(diff.deletes).toEqual([{ collection: 'txns', id: a.txns[0]!.id }])
  })

  it('keeps every category after saving one edited budget and one new category', async () => {
    const db = new MemoryDb()
    const a = emptyState()
    const b = addCategory(setBudget(a, 'food', 500), 'Pets', 'out')
    await db.apply(diffState(a, b))
    const loaded = rowsToState(await db.load())
    expect(loaded.categories.map((c) => c.name)).toEqual(b.categories.map((c) => c.name))
    expect(loaded.categories.find((c) => c.id === 'food')?.budget).toBe(500)
  })

  it('rejects a row that is not valid JSON instead of silently losing it', () => {
    expect(() => rowsToState([{ collection: 'txns', id: 'x', json: '{bad' }])).toThrow()
  })

  it('applies writes in order, and reports a failure', async () => {
    const db = new MemoryDb()
    const errors: unknown[] = []
    const writer = new Writer(db, (e) => errors.push(e))
    const a = emptyState()
    const b = add(a)
    const c = add(b)
    writer.save(a, b)
    writer.save(b, c)
    await writer.flush()
    expect(rowsToState(await db.load())).toEqual(c)
    db.fail = true
    writer.save(c, add(c))
    await writer.flush()
    expect(errors).toHaveLength(1)
  })

  it('retries a failed write with the next save, so nothing is lost', async () => {
    const db = new MemoryDb()
    const writer = new Writer(db, () => {})
    const a = emptyState()
    const b = add(a)
    const c = add(b)
    db.fail = true
    writer.save(a, b)
    await writer.flush()
    db.fail = false
    writer.save(b, c)
    await writer.flush()
    expect(rowsToState(await db.load()).txns).toEqual(c.txns)
  })
})
