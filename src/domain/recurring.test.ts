import { describe, expect, it } from 'vitest'
import { addCashTxn, addManualTxn, emptyState } from './ledger'
import { detectRecurring } from './recurring'
import type { AppState } from './types'

const TODAY = '2026-11-07'

const spend = (s: AppState, payee: string, amount: number, date: string, categoryId = 'subs') =>
  addManualTxn(s, { type: 'out', amount, categoryId, payee, note: '', date })
const series = (s: AppState, payee: string, amount: number, dates: string[]) =>
  dates.reduce((state, date) => spend(state, payee, amount, date), s)

describe('detectRecurring', () => {
  it('spots a monthly pattern with a steady amount', () => {
    const s = series(emptyState(), 'Invented Music', 19900, ['2026-04-01', '2026-05-01', '2026-05-31'])
    expect(detectRecurring(s.txns, TODAY)).toEqual({
      patterns: [{ key: 'inventedmusic', payee: 'Invented Music', amount: 19900, cycle: 'Monthly', count: 3, lastDate: '2026-05-31', intervalDays: 30 }],
      thin: [],
      considered: 3,
    })
  })

  it('spots a yearly pattern after two charges a year apart', () => {
    const s = series(emptyState(), 'Invented Vault', 499000, ['2024-03-01', '2025-03-01'])
    expect(detectRecurring(s.txns, TODAY).patterns).toEqual([
      { key: 'inventedvault', payee: 'Invented Vault', amount: 499000, cycle: 'Yearly', count: 2, lastDate: '2025-03-01', intervalDays: 365 },
    ])
  })

  it('rejects a payee that does not keep a regular interval', () => {
    const s = series(emptyState(), 'Invented Corner Shop', 20000, ['2026-04-01', '2026-04-20', '2026-06-01'])
    expect(detectRecurring(s.txns, TODAY).patterns).toEqual([])
  })

  it('rejects a payee whose amounts vary too much', () => {
    const s = series(emptyState(), 'Invented Grocer', 1000, ['2026-04-01', '2026-05-01', '2026-05-31'])
    const varied = spend(spend(s, 'Invented Grocer', 5000, '2026-06-30'), 'Invented Grocer', 1000, '2026-07-30')
    expect(detectRecurring(varied.txns, TODAY).patterns).toEqual([])
  })

  it('reports a two-charge monthly pattern as too thin to judge', () => {
    const s = series(emptyState(), 'Invented Letters', 4900, ['2026-04-01', '2026-05-01'])
    expect(detectRecurring(s.txns, TODAY)).toEqual({
      patterns: [],
      thin: [{ key: 'inventedletters', payee: 'Invented Letters', count: 2, intervalDays: 30 }],
      considered: 2,
    })
  })

  it('ignores cash, lent money, income and unnamed payees', () => {
    let s = emptyState()
    for (const date of ['2026-04-01', '2026-05-01', '2026-05-31']) {
      s = addCashTxn(s, { amount: 2000, categoryId: 'food', payee: 'Invented Cash', note: '', date, kind: 'spend' })
      s = spend(s, 'Invented Friend', 2000, date, 'lent')
      s = addManualTxn(s, { type: 'in', amount: 2000, categoryId: 'gift', payee: 'Invented Gift', note: '', date })
      s = spend(s, 'Unknown payee', 2000, date)
    }
    s = spend(s, 'Invented Music', 19900, '2026-05-01')
    expect(detectRecurring(s.txns, TODAY)).toEqual({ patterns: [], thin: [], considered: 1 })
  })

  it('ignores future and damaged dates instead of inventing a pattern', () => {
    let s = series(emptyState(), 'Invented Music', 19900, ['2026-04-01', '2026-05-01'])
    s = spend(s, 'Invented Music', 19900, '2026-12-01')
    s = spend(s, 'Invented Music', 19900, '2026-13-01')
    expect(detectRecurring(s.txns, TODAY)).toEqual({
      patterns: [],
      thin: [{ key: 'inventedmusic', payee: 'Invented Music', count: 2, intervalDays: 30 }],
      considered: 2,
    })
  })

  it('judges only the last six charges, so an old gap does not hide a pattern', () => {
    const s = series(emptyState(), 'Invented Music', 19900, [
      '2024-11-01', '2024-12-01', '2025-03-02', '2025-04-02', '2025-05-02', '2025-06-02', '2025-07-02', '2025-08-02',
    ])
    expect(detectRecurring(s.txns, TODAY).patterns).toEqual([
      { key: 'inventedmusic', payee: 'Invented Music', amount: 19900, cycle: 'Monthly', count: 6, lastDate: '2025-08-02', intervalDays: 31 },
    ])
  })

  it('does not hide a gap inside the last six charges', () => {
    const s = series(emptyState(), 'Invented Music', 19900, [
      '2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-06-01', '2026-07-01',
    ])
    expect(detectRecurring(s.txns, TODAY).patterns).toEqual([])
  })
})
