import { describe, expect, it } from 'vitest'
import { applyMerge, createBackup, mergePlan, openBackup } from './backup'
import { emptyState, monthTotals, suggestDecision } from './ledger'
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
    const initial = emptyState()
    initial.txns = [{ id: 'a', type: 'out', amount: 100, categoryId: 'food', payee: 'Invented Shop', note: '', date: '2026-01-01', source: 'manual' }]
    const state = savePayeeRule(initial, 'Invented Shop', 'food')
    expect(suggestDecision(state, { id: 'x', nativeId: 'x', from: 'BANK', body: '', receivedAt: 1, status: 'pending', amount: 100, type: 'out', ref: null, account: null, payee: 'Invented Shop' })).toMatchObject({ categoryId: 'food', fromRule: true })
  })

  it('does not count cash transfers and adjustments as spending or income', () => {
    const state = emptyState()
    state.txns = [
      { id: 'a', type: 'out', amount: 100, categoryId: 'cash-transfer', payee: 'Shop', note: '', date: '2026-01-01', source: 'manual', cashKind: 'withdrawal' },
      { id: 'b', type: 'in', amount: 200, categoryId: 'cash-adjustment', payee: 'Shop', note: '', date: '2026-01-01', source: 'manual', cashKind: 'adjustment-in' },
    ]
    expect(payeeHistory(state, 'Shop')).toMatchObject({ spent: 0, received: 0, count: 0, entries: state.txns })
  })

  it('rejects ambiguous backup aliases but skips a conflicting merge', async () => {
    const state = emptyState()
    state.payeeAliases = [{ id: 'a', name: 'Shop', alias: 'Other' }, { id: 'b', name: 'Third', alias: 'Other' }]
    await expect(openBackup(await createBackup(state, 'invented password', '2026-01-01'), 'invented password')).rejects.toThrow('payee alias')
    const local = { ...emptyState(), payeeAliases: [state.payeeAliases[0]!] }
    const imported = { ...emptyState(), payeeAliases: [state.payeeAliases[1]!] }
    expect(mergePlan(local, imported)).toMatchObject({ payeeAliases: [], conflicts: 1 })
  })

  it('merges two groups and reverses the group merge without losing either group', () => {
    const state = emptyState()
    state.txns = ['A', 'B', 'C', 'D'].map((payee, i) => ({ id: String(i), type: 'out' as const, amount: (i + 1) * 100, categoryId: 'food', payee, note: '', date: '2026-01-01', source: 'manual' as const }))
    const one = mergePayee(state, 'A', 'B')
    const two = mergePayee(one, 'C', 'D')
    const joined = mergePayee(two, 'A', 'C')
    expect(payeeHistory(joined, 'D').spent).toBe(1000)
    const separated = unmergePayee(joined, 'C')
    expect(payeeHistory(separated, 'B').spent).toBe(300)
    expect(payeeHistory(separated, 'D').spent).toBe(700)
    expect(separated.txns).toEqual(state.txns)
  })

  it('rejects backup totals too large to represent and handles legacy data safely', async () => {
    const state = emptyState()
    state.txns = [Number.MAX_SAFE_INTEGER, 1].map((amount, i) => ({ id: String(i), type: 'out' as const, amount, categoryId: 'food', payee: 'Shop', note: '', date: '2026-01-01', source: 'manual' as const }))
    await expect(openBackup(await createBackup(state, 'invented password', '2026-01-01'), 'invented password')).rejects.toThrow('payee totals')
    expect(payeeHistory(state, 'Shop')).toMatchObject({ spent: Number.MAX_SAFE_INTEGER, overflow: true })
  })

  it('rejects excessive alias names and group sizes', () => {
    const state = emptyState()
    expect(() => mergePayee(state, 'A', 'x'.repeat(501))).toThrow()
    state.payeeAliases = Array.from({ length: 500 }, (_, i) => ({ id: String(i), name: 'A', alias: `alias${i}` }))
    expect(() => mergePayee(state, 'A', 'B')).toThrow('at most 500 payee names')
  })

  it('nets linked refunds against the purchase month and category', () => {
    const state = emptyState()
    state.txns = [
      { id: 'a', type: 'out', amount: 1000, categoryId: 'food', payee: 'Shop', note: '', date: '2026-01-01', source: 'manual' },
      { id: 'b', type: 'in', amount: 300, categoryId: 'refund', payee: 'Shop', note: '', date: '2026-02-01', source: 'manual', refundOf: 'a' },
    ]
    expect(payeeHistory(state, 'Shop')).toMatchObject({ spent: 700, received: 0, months: [{ month: '2026-01', spent: 700 }], categories: [{ id: 'food', amount: 700 }] })
    state.txns[1]!.payee = 'Other Shop Name'
    expect(payeeHistory(state, 'Shop').spent).toBe(700)
    expect(payeeHistory(state, 'Other Shop Name').received).toBe(0)
    expect(payeeHistory(state, 'Other Shop Name').count).toBe(0)
  })

  it('round-trips group links and rejects cyclic or oversized backup aliases', async () => {
    const state = mergePayee(mergePayee(mergePayee(emptyState(), 'A', 'B'), 'C', 'D'), 'A', 'C')
    const opened = await openBackup(await createBackup(state, 'invented password', '2026-01-01'), 'invented password')
    expect(opened.data.payeeAliases).toEqual(state.payeeAliases)
    const cyclic = { ...state, payeeAliases: [...state.payeeAliases, { id: 'cycle', name: 'D', alias: 'A' }] }
    await expect(openBackup(await createBackup(cyclic, 'invented password', '2026-01-01'), 'invented password')).rejects.toThrow('payee alias')
    const oversized = { ...state, payeeAliases: [{ id: 'long', name: 'A', alias: 'x'.repeat(501) }] }
    await expect(openBackup(await createBackup(oversized, 'invented password', '2026-01-01'), 'invented password')).rejects.toThrow('payee alias')
  })

  it('does not let unrelated invalid refund totals hide a safe payee history', () => {
    const state = emptyState()
    state.txns = [
      { id: 'a', type: 'out', amount: 100, categoryId: 'food', payee: 'Shop', note: '', date: '2026-01-01', source: 'manual' },
      { id: 'other', type: 'out', amount: 100, categoryId: 'food', payee: 'Elsewhere', note: '', date: '2026-01-01', source: 'manual' },
      ...[Number.MAX_SAFE_INTEGER, 1].map((amount, i) => ({ id: `r${i}`, type: 'in' as const, amount, categoryId: 'refund', payee: 'Elsewhere', note: '', date: '2026-01-02', source: 'manual' as const, refundOf: 'other' })),
    ]
    expect(payeeHistory(state, 'Shop')).toMatchObject({ spent: 100, overflow: false })
  })

  it.each([
    ['duplicate', [{ id: 'local', name: 'A', alias: 'B' }], { id: 'remote', name: 'A', alias: 'B' }],
    ['reverse', [{ id: 'local', name: 'A', alias: 'B' }], { id: 'remote', name: 'B', alias: 'A' }],
    ['cycle', [{ id: 'one', name: 'A', alias: 'B' }, { id: 'two', name: 'B', alias: 'C' }], { id: 'remote', name: 'C', alias: 'A' }],
    ['limit', Array.from({ length: 500 }, (_, i) => ({ id: `id${i}`, name: 'A', alias: `alias${i}` })), { id: 'remote', name: 'A', alias: 'extra' }],
  ])('skips a conflicting %s alias but imports other data', (_kind, localAliases, incomingAlias) => {
    const local = { ...emptyState(), payeeAliases: localAliases }
    const imported = { ...emptyState(), payeeAliases: [incomingAlias], debts: [{ id: 'debt', person: 'Invented Person', personId: null, match: 'invented', note: '', nextAsk: '2026-01-01', events: [] }], txns: [{ id: 'entry', type: 'out' as const, amount: 100, categoryId: 'food', payee: 'A', note: '', date: '2026-01-01', source: 'manual' as const }] }
    const plan = mergePlan(local, imported)
    expect(plan.conflicts).toBe(1)
    const merged = applyMerge(local, plan, imported)
    expect(merged.payeeAliases).toEqual(localAliases)
    expect(merged.txns).toEqual(imported.txns)
    expect(merged.debts).toEqual(imported.debts)
  })

  it('validates a rule category against payee direction', () => {
    const state = emptyState()
    state.txns = [{ id: 'a', type: 'out', amount: 1, categoryId: 'food', payee: 'Shop', note: '', date: '2026-01-01', source: 'manual' }]
    expect(() => savePayeeRule(state, 'Shop', 'sal')).toThrow()
    expect(savePayeeRule(state, 'Shop', 'food').rules.shop).toBe('food')
    state.txns[0]!.type = 'in'
    expect(() => savePayeeRule(state, 'Shop', 'food')).toThrow()
    expect(savePayeeRule(state, 'Shop', 'sal').rules.shop).toBe('sal')
  })

  it('keeps digits and prefers the most specific rule', () => {
    const s = emptyState()
    s.rules = { cafe: 'food' }
    s.txns = [{ id: 'a', type: 'out', amount: 1, categoryId: 'groc', payee: 'Cafe 99', note: '', date: '2026-01-01', source: 'manual' }]
    const state = savePayeeRule(s, 'Cafe 99', 'groc')
    expect(state.rules.cafe99).toBe('groc')
    expect(suggestDecision(state, { id: 'x', nativeId: 'x', from: 'BANK', body: '', receivedAt: 1, status: 'pending', amount: 1, type: 'out', ref: null, account: null, payee: 'Cafe 99' })).toMatchObject({ categoryId: 'groc' })
    const onlySpecific = { ...state, rules: { cafe99: 'groc' } }
    expect(suggestDecision(onlySpecific, { id: 'x', nativeId: 'x', from: 'BANK', body: '', receivedAt: 1, status: 'pending', amount: 1, type: 'out', ref: null, account: null, payee: 'Cafe Coffee Day' })).toMatchObject({ categoryId: null, fromRule: false })
  })

  it('agrees with monthly totals for cash and counts only contributing entries', () => {
    const state = emptyState()
    state.txns = [
      { id: 'w', type: 'out', amount: 100, categoryId: 'cash-transfer', payee: 'Cash', note: '', date: '2026-01-01', source: 'manual', cashKind: 'withdrawal' },
      { id: 'a', type: 'out', amount: 20, categoryId: 'cash-adjustment', payee: 'Cash', note: '', date: '2026-01-02', source: 'manual', cashKind: 'adjustment-out' },
      { id: 'i', type: 'in', amount: 30, categoryId: 'cash-adjustment', payee: 'Cash', note: '', date: '2026-01-03', source: 'manual', cashKind: 'adjustment-in' },
    ]
    const history = payeeHistory(state, 'Cash')
    expect(history.spent).toBe(monthTotals(state, '2026-01').spent)
    expect(history.count).toBe(1)
    expect(history.entries).toHaveLength(3)
  })
})
