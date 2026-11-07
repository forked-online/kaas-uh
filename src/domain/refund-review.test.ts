import { expect, it } from 'vitest'
import { createBackup, openBackup } from './backup'
import { addDebt, addManualTxn, deleteDebt, emptyState, linkRefund, monthTotals, refundCandidates } from './ledger'

it('unlinks surviving refunds when deleting a debt and its entries, and keeps backups readable', async () => {
  let s = addDebt(emptyState(), { person: 'Invented person', amount: 10000, note: '', date: '2026-01-01', askOn: '2026-01-02' })
  s = addManualTxn(s, { type: 'out', amount: 10000, categoryId: 'shop', payee: 'Invented shop', note: '', date: '2026-01-01' })
  const purchase = s.txns[1]!
  s = { ...s, txns: s.txns.map((t) => t.id === purchase.id ? { ...t, debtId: s.debts[0]!.id } : t) }
  s = addManualTxn(s, { type: 'in', amount: 10000, categoryId: 'refund', payee: 'Invented shop', note: '', date: '2026-02-01' })
  s = linkRefund(s, s.txns[2]!.id, purchase.id)
  const after = deleteDebt(s, s.debts[0]!.id)
  const opened = await openBackup(await createBackup(after, 'invented password', '2026-02-01'), 'invented password')
  expect(opened.data.txns).toHaveLength(1)
  expect(opened.data.txns[0]?.refundOf).toBeUndefined()
  expect(monthTotals(after, '2026-02').income).toBe(10000)
})

it('keeps only the five best candidates, ranked by payee then recency', () => {
  let s = emptyState()
  for (let i = 0; i < 300; i++) {
    s = addManualTxn(s, { type: 'out', amount: 10000, categoryId: 'shop', payee: i < 7 ? 'Invented shop' : 'Another shop', note: '', date: i < 7 ? `2026-01-0${i + 1}` : '2026-01-30' })
  }
  s = addManualTxn(s, { type: 'in', amount: 10000, categoryId: 'refund', payee: 'Invented shop', note: '', date: '2026-02-01' })
  expect(refundCandidates(s, s.txns[300]!).map((t) => t.id)).toEqual([6, 5, 4, 3, 2].map((i) => s.txns[i]!.id))
})
