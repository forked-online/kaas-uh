import { describe, expect, it } from 'vitest'
import { createBackup, mergePlan, openBackup } from './backup'
import { emptyState, suggestDecision } from './ledger'
import { mergePayee, payeeHistory, savePayeeRule, unmergePayee } from './payees'

describe('payee history', () => {
  it('totals lifetime entries separately from money lent and repaid', () => {
    const state = emptyState()
    state.txns = [
      { id: 'a', type: 'out', amount: 10000, categoryId: 'food', payee: 'Shop', note: '', date: '2026-01-01', source: 'manual' },
      { id: 'b', type: 'in', amount: 3000, categoryId: 'gift', payee: 'Shop', note: '', date: '2026-02-01', source: 'manual' },
      { id: 'c', type: 'out', amount: 2000, categoryId: 'lent', payee: 'Shop', note: '', date: '2026-02-02', source: 'manual' },
      { id: 'd', type: 'in', amount: 1000, categoryId: 'repay', payee: 'Shop', note: '', date: '2026-02-03', source: 'manual' },
    ]
    expect(payeeHistory(state, 'Shop')).toMatchObject({ spent: 10000, received: 3000, lent: 2000, repaid: 1000, count: 4 })
  })

  it('merges and reverses variants without changing entries or grouping unknown payees', () => {
    const state = emptyState()
    state.txns = [
      { id: 'a', type: 'out', amount: 100, categoryId: 'food', payee: 'Shop', note: '', date: '2026-01-01', source: 'manual' },
      { id: 'b', type: 'out', amount: 200, categoryId: 'food', payee: 'Shop Ltd', note: '', date: '2026-01-02', source: 'manual' },
      { id: 'c', type: 'out', amount: 300, categoryId: 'food', payee: 'Unknown payee', note: '', date: '2026-01-03', source: 'manual' },
    ]
    const merged = mergePayee(state, 'Shop', 'Shop Ltd')
    expect(payeeHistory(merged, 'Shop').spent).toBe(300)
    expect(merged.txns).toEqual(state.txns)
    expect(payeeHistory(unmergePayee(merged, 'Shop Ltd'), 'Shop').spent).toBe(100)
    expect(payeeHistory(merged, 'Unknown payee').entries).toEqual([])
    expect(() => mergePayee(state, 'Shop', 'Unknown payee')).toThrow()
  })

  it('reports average, months and category mix from the entries', () => {
    const state = emptyState()
    state.txns = [
      { id: 'a', type: 'out', amount: 100, categoryId: 'food', payee: 'Shop', note: '', date: '2026-01-01', source: 'manual' },
      { id: 'b', type: 'out', amount: 200, categoryId: 'groc', payee: 'Shop', note: '', date: '2026-02-02', source: 'manual' },
    ]
    expect(payeeHistory(state, 'Shop')).toMatchObject({ average: 150, months: [{ month: '2026-01', spent: 100 }, { month: '2026-02', spent: 200 }], categories: [{ id: 'food', amount: 100 }, { id: 'groc', amount: 200 }], last: '2026-02-02' })
  })

  it('creates a rule understood by message suggestions', () => {
    const state = savePayeeRule(emptyState(), 'Invented Shop', 'food')
    expect(suggestDecision(state, { id: 'x', nativeId: 'x', from: 'BANK', body: '', receivedAt: 1, status: 'pending', amount: 100, type: 'out', ref: null, account: null, payee: 'Invented Shop' })).toMatchObject({ categoryId: 'food', fromRule: true })
  })

  it('does not count cash transfers and adjustments as spending or income', () => {
    const state = emptyState()
    state.txns = [
      { id: 'a', type: 'out', amount: 100, categoryId: 'cash-transfer', payee: 'Shop', note: '', date: '2026-01-01', source: 'manual', cashKind: 'withdrawal' },
      { id: 'b', type: 'in', amount: 200, categoryId: 'cash-adjustment', payee: 'Shop', note: '', date: '2026-01-01', source: 'manual', cashKind: 'adjustment-in' },
    ]
    expect(payeeHistory(state, 'Shop')).toMatchObject({ spent: 0, received: 0, count: 2 })
  })

  it('rejects ambiguous aliases when restoring or merging backups', async () => {
    const state = emptyState()
    state.payeeAliases = [{ id: 'a', name: 'Shop', alias: 'Other' }, { id: 'b', name: 'Third', alias: 'Other' }]
    await expect(openBackup(await createBackup(state, 'invented password', '2026-01-01'), 'invented password')).rejects.toThrow('payee alias')
    const local = { ...emptyState(), payeeAliases: [state.payeeAliases[0]!] }
    const imported = { ...emptyState(), payeeAliases: [state.payeeAliases[1]!] }
    expect(() => mergePlan(local, imported)).toThrow('payee alias')
  })
})
