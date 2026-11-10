import { describe, expect, it } from 'vitest'
import { applyMerge, MAX_SHOWN_DIFFERENCES, mergePlan, type BackupData } from './backup'
import { addManualTxn, emptyState } from './ledger'
import type { AppState, Txn } from './types'

// Invented values only.
const TODAY = '2026-11-07'
const backupOf = (s: AppState): BackupData => ({
  txns: s.txns, subs: s.subs, debts: s.debts, messages: s.messages, categories: s.categories, payeeAliases: s.payeeAliases, bills: s.bills, subDismissals: s.subDismissals, people: s.people, groups: s.groups, events: s.events, sharedExpenses: s.sharedExpenses, settlements: s.settlements, rules: s.rules,
})
const spend = (s: AppState, payee: string, amount = 10000) => addManualTxn(s, { type: 'out', amount, categoryId: 'food', payee, note: '', date: TODAY })
const edit = (s: AppState, id: string, change: Partial<Txn>) => ({ ...s, txns: s.txns.map((t) => (t.id === id ? { ...t, ...change } : t)) })

describe('records that differ on import', () => {
  const base = spend(spend(emptyState(), 'Invented Cafe'), 'Invented Store')
  const [cafe, store] = base.txns as [Txn, Txn]
  const phone = edit(edit(base, cafe.id, { note: 'phone note' }), store.id, { amount: 20000 })
  const backup = backupOf(edit(edit(base, cafe.id, { note: 'backup note' }), store.id, { amount: 30000 }))

  it('lists each one, with what the phone and the backup say', () => {
    const plan = mergePlan(phone, backup)
    expect(plan.conflicts).toBe(2)
    expect(plan.differences).toHaveLength(2)
    expect(plan.differences[0]).toMatchObject({ key: `txns/${cafe.id}`, collection: 'txns', id: cafe.id })
    expect(plan.differences[0]!.phone).toContain('phone note')
    expect(plan.differences[0]!.backup).toContain('backup note')
    expect(plan.differences[1]!.phone).toContain('200')
    expect(plan.differences[1]!.backup).toContain('300')
  })

  it('keeps the phone version by default', () => {
    const merged = applyMerge(phone, mergePlan(phone, backup), backup)
    expect(merged.txns).toEqual(phone.txns)
  })

  it('takes the backup version of only the chosen record', () => {
    const merged = applyMerge(phone, mergePlan(phone, backup), backup, [`txns/${cafe.id}`])
    expect(merged.txns.find((t) => t.id === cafe.id)?.note).toBe('backup note')
    expect(merged.txns.find((t) => t.id === store.id)?.amount).toBe(20000)
    expect(merged.txns.map((t) => t.id)).toEqual(phone.txns.map((t) => t.id))
  })

  it('ignores a chosen key that is not one of the differences', () => {
    const merged = applyMerge(phone, mergePlan(phone, backup), backup, ['txns/not-a-difference', 'constructor'])
    expect(merged.txns).toEqual(phone.txns)
  })

  it('refuses a choice that would break the data, and changes nothing', () => {
    const purchase = spend(emptyState(), 'Invented Shop', 10000)
    const bought = purchase.txns[0]!
    const refunded = addManualTxn(purchase, { type: 'in', amount: 5000, categoryId: 'refund', payee: 'Invented Shop', note: '', date: TODAY })
    const local = { ...refunded, txns: refunded.txns.map((t) => (t.categoryId === 'refund' ? { ...t, refundOf: bought.id } : t)) }
    const smaller = backupOf(edit(local, bought.id, { amount: 3000 }))
    const plan = mergePlan(local, smaller)
    expect(plan.differences).toHaveLength(1)
    expect(() => applyMerge(local, plan, smaller, [`txns/${bought.id}`])).toThrow(/refund amount/)
  })

  it(`shows at most ${MAX_SHOWN_DIFFERENCES}, and still counts every one`, () => {
    let s = emptyState()
    for (let i = 0; i < MAX_SHOWN_DIFFERENCES + 5; i++) s = spend(s, `Invented Payee ${i}`)
    const changed = backupOf({ ...s, txns: s.txns.map((t) => ({ ...t, note: 'changed' })) })
    const plan = mergePlan(s, changed)
    expect(plan.differences).toHaveLength(MAX_SHOWN_DIFFERENCES)
    expect(plan.conflicts).toBe(MAX_SHOWN_DIFFERENCES + 5)
  })

  it('lists a record it cannot add, with the reason', () => {
    const local = { ...emptyState(), payeeAliases: [{ id: 'a1', name: 'Invented A', alias: 'Invented B' }] }
    const incoming = backupOf({ ...emptyState(), payeeAliases: [{ id: 'a2', name: 'Invented B', alias: 'Invented A' }] })
    const plan = mergePlan(local, incoming)
    expect(plan.skipped).toEqual([{ collection: 'payeeAliases', id: 'a2', label: 'Invented A → Invented B', reason: expect.stringMatching(/loop|already/) }])
  })
})
