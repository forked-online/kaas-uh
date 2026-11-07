import { describe, expect, it } from 'vitest'
import { addCashTxn, cashBalance, deleteTxn, emptyState, ingestInbox, logBatch, logMessage, monthTotals, suggestDecision } from './ledger'
import { createBackup, openBackup } from './backup'
import { loadState, MemoryDb } from '../store/persist'

describe('cash wallet', () => {
  it('recognises an invented ATM cash withdrawal wording', () => {
    const s = ingestInbox(emptyState(), [{ id: '2', address: 'XX-FAKEBK', body: 'Cash withdrawal of INR 250 from account XX0000 at ATM', date: 1 }], 2).state
    expect(s.messages).toHaveLength(1)
    expect(suggestDecision(s, s.messages[0]!)).toEqual({ kind: 'cash' })
  })
  it('suggests moving a withdrawal to cash without counting it as spending', () => {
    const s = ingestInbox(emptyState(), [{ id: '1', address: 'XX-FAKEBK', body: 'Rs 500 withdrawn from a/c XX0000 at ATM on 01-01-2026', date: new Date('2026-01-01T12:00:00').getTime() }], Date.now()).state
    const message = s.messages[0]!
    expect(suggestDecision(s, message)).toEqual({ kind: 'cash' })
    expect(() => logBatch(s, [message.id], 'food', '')).toThrow('cash')
    const logged = logMessage(s, message.id, { kind: 'cash', note: '' })
    expect(cashBalance(logged)).toBe(50000)
    expect(monthTotals(logged, '2026-01').spent).toBe(0)
  })

  it('counts cash spending in its own month and makes adjustments deletable', async () => {
    let s = addCashTxn(emptyState(), { kind: 'adjustment-in', amount: 50000, categoryId: 'cash-adjustment', payee: 'Cash adjustment', note: '', date: '2026-01-01' })
    s = addCashTxn(s, { kind: 'spend', amount: 12000, categoryId: 'food', payee: 'Invented shop', note: '', date: '2026-02-01' })
    s = addCashTxn(s, { kind: 'adjustment-out', amount: 3000, categoryId: 'cash-adjustment', payee: 'Cash adjustment', note: '', date: '2026-02-02' })
    expect(cashBalance(s)).toBe(35000)
    expect(monthTotals(s, '2026-01').income).toBe(0)
    expect(monthTotals(s, '2026-02').spent).toBe(15000)
    expect(cashBalance(deleteTxn(s, s.txns[2]!.id))).toBe(38000)
    const data = (await openBackup(await createBackup(s, 'invented password', '2026-02-02'), 'invented password')).data
    expect(data.txns).toEqual(s.txns)
  })

  it('migrates a frozen V1 entry without turning it into cash', async () => {
    const db = new MemoryDb()
    db.rows.set('txns/v1', { collection: 'txns', id: 'v1', json: '{"id":"v1","type":"out","amount":500,"categoryId":"food","payee":"Invented shop","note":"","date":"2026-01-01","source":"manual"}' })
    const s = await loadState(db)
    expect(s.txns[0]?.cashKind).toBeNull()
    expect(cashBalance(s)).toBe(0)
    expect(monthTotals(s, '2026-01').spent).toBe(500)
  })
})
