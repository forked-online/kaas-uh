import { describe, expect, it } from 'vitest'
import { addManualTxn, categorySpend, deleteTxn, emptyState, linkRefund, monthTotals, refundCandidates } from './ledger'
import { applyMerge, createBackup, mergePlan, openBackup } from './backup'
import { MemoryDb, loadState } from '../store/persist'

describe('refunds', () => {
  it('nets a confirmed refund in the purchase month and category', () => {
    let s = addManualTxn(emptyState(), { type: 'out', amount: 200000, categoryId: 'shop', payee: 'Invented shop', note: '', date: '2026-01-01' })
    s = addManualTxn(s, { type: 'in', amount: 200000, categoryId: 'refund', payee: 'Invented shop', note: '', date: '2026-02-01' })
    s = linkRefund(s, s.txns[1]!.id, s.txns[0]!.id)
    expect(monthTotals(s, '2026-01').spent).toBe(0)
    expect(monthTotals(s, '2026-02').income).toBe(0)
    expect(categorySpend(s, 'shop', '2026-01')).toBe(0)
    expect(monthTotals(deleteTxn(s, s.txns[1]!.id), '2026-01').spent).toBe(200000)
    expect(monthTotals(deleteTxn(s, s.txns[0]!.id), '2026-02').income).toBe(200000)
  })

  it('supports partial refunds and rejects a cumulative over-refund', () => {
    let s = addManualTxn(emptyState(), { type: 'out', amount: 200000, categoryId: 'shop', payee: 'Invented shop', note: '', date: '2026-01-01' })
    s = addManualTxn(s, { type: 'in', amount: 70000, categoryId: 'refund', payee: 'Invented shop', note: '', date: '2026-02-01' })
    s = addManualTxn(s, { type: 'in', amount: 140000, categoryId: 'refund', payee: 'Invented shop', note: '', date: '2026-02-02' })
    s = linkRefund(s, s.txns[1]!.id, s.txns[0]!.id)
    expect(monthTotals(s, '2026-01').spent).toBe(130000)
    expect(() => linkRefund(s, s.txns[2]!.id, s.txns[0]!.id)).toThrow('exceed')
    s = addManualTxn(s, { type: 'in', amount: 130000, categoryId: 'refund', payee: 'Invented shop', note: '', date: '2026-02-03' })
    s = linkRefund(s, s.txns[3]!.id, s.txns[0]!.id)
    expect(categorySpend(s, 'shop', '2026-01')).toBe(0)
  })

  it('suggests matching payees first, then recent eligible purchases without linking', () => {
    let s = addManualTxn(emptyState(), { type: 'out', amount: 20000, categoryId: 'shop', payee: 'Invented shop', note: '', date: '2026-01-01' })
    s = addManualTxn(s, { type: 'out', amount: 20000, categoryId: 'food', payee: 'Another shop', note: '', date: '2026-01-02' })
    s = addManualTxn(s, { type: 'out', amount: 5000, categoryId: 'food', payee: 'Invented shop', note: '', date: '2026-01-03' })
    s = addManualTxn(s, { type: 'in', amount: 10000, categoryId: 'refund', payee: 'Invented shop', note: '', date: '2026-02-01' })
    expect(refundCandidates(s, s.txns[3]!).map((t) => t.id)).toEqual([s.txns[0]!.id, s.txns[1]!.id])
    expect(monthTotals(s, '2026-02').income).toBe(10000)
  })

  it('round-trips linked refunds through encrypted backups', async () => {
    let s = addManualTxn(emptyState(), { type: 'out', amount: 10000, categoryId: 'shop', payee: 'Invented shop', note: '', date: '2026-01-01' })
    s = addManualTxn(s, { type: 'in', amount: 10000, categoryId: 'refund', payee: 'Invented shop', note: '', date: '2026-02-01' })
    s = linkRefund(s, s.txns[1]!.id, s.txns[0]!.id)
    const opened = await openBackup(await createBackup(s, 'invented password', '2026-02-01'), 'invented password')
    expect(opened.data.txns).toEqual(s.txns)
  })

  it('loads a frozen V1 transaction without inventing a refund link', async () => {
    const db = new MemoryDb()
    db.rows.set('txns/v1', { collection: 'txns', id: 'v1', json: '{"id":"v1","type":"out","amount":10000,"categoryId":"shop","payee":"Invented shop","note":"","date":"2026-01-01","source":"manual"}' })
    const loaded = await loadState(db)
    expect(loaded.txns[0]?.refundOf).toBeNull()
    expect(monthTotals(loaded, '2026-01').spent).toBe(10000)
  })

  it('rejects a backup whose refund exceeds its purchase', async () => {
    let s = addManualTxn(emptyState(), { type: 'out', amount: 10000, categoryId: 'shop', payee: 'Invented shop', note: '', date: '2026-01-01' })
    s = addManualTxn(s, { type: 'in', amount: 11000, categoryId: 'refund', payee: 'Invented shop', note: '', date: '2026-02-01' })
    s = { ...s, txns: [s.txns[0]!, { ...s.txns[1]!, refundOf: s.txns[0]!.id }] }
    await expect(openBackup(await createBackup(s, 'invented password', '2026-02-01'), 'invented password')).rejects.toThrow('refund')
  })

  it('does not merge a refund link that would over-refund a local purchase', () => {
    let s = addManualTxn(emptyState(), { type: 'out', amount: 10000, categoryId: 'shop', payee: 'Invented shop', note: '', date: '2026-01-01' })
    s = addManualTxn(s, { type: 'in', amount: 8000, categoryId: 'refund', payee: 'Invented shop', note: '', date: '2026-02-01' })
    const incoming = linkRefund(s, s.txns[1]!.id, s.txns[0]!.id)
    let local = addManualTxn({ ...s, txns: [s.txns[0]!] }, { type: 'in', amount: 5000, categoryId: 'refund', payee: 'Invented shop', note: '', date: '2026-02-02' })
    local = linkRefund(local, local.txns[1]!.id, local.txns[0]!.id)
    const merged = applyMerge(local, mergePlan(local, incoming), incoming)
    expect(monthTotals(merged, '2026-01').spent).toBe(5000)
  })
})
