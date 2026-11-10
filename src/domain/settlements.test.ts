import { describe, expect, it } from 'vitest'
import { createEvent, createGroup } from './events'
import { emptyState, monthTotals } from './ledger'
import { addSharedExpense, balances, personShared } from './shared'
import { addSettlement, settlementFromSms, settlementPlan } from './settlements'
import type { AppState, Person } from './types'

const p = (id: string): Person => ({ id, name: `Invented ${id}`, phone: null, archivedAt: null })
function world() {
  let s: AppState = { ...emptyState(), people: ['a', 'b', 'c'].map(p) }
  const g = createGroup(s, 'Invented Trip', ['a', 'b', 'c']); s = g.state
  const e = createEvent(s, { name: 'Invented Dinner', groupId: g.group.id }); s = e.state
  return { s, groupId: g.group.id, eventId: e.event.id }
}
const expense = (s: AppState, eventId: string, paidBy: string, total: number, participants: { who: string; amount: number }[]) => addSharedExpense(s, {
  eventId, paidBy, total, date: '2026-11-10', payee: 'Invented meal', note: '', method: 'exact', categoryId: 'food', participants,
}).state

describe('settlements', () => {
  it("simplifies a group's balances into at most n-1 transfers", () => {
    const { s, groupId, eventId } = world()
    const paid = expense(s, eventId, 'me', 60000, [{ who: 'me', amount: 20000 }, { who: 'a', amount: 20000 }, { who: 'b', amount: 20000 }])
    expect(settlementPlan(paid, { groupId })).toEqual([{ from: 'a', to: 'me', amount: 20000 }, { from: 'b', to: 'me', amount: 20000 }])
  })

  it('keeps original payers when simplification is off, and subtracts existing settlements', () => {
    const { s, groupId, eventId } = world()
    const paid = expense(s, eventId, 'me', 40000, [{ who: 'me', amount: 20000 }, { who: 'a', amount: 20000 }])
    const split = expense(paid, eventId, 'a', 20000, [{ who: 'a', amount: 10000 }, { who: 'b', amount: 10000 }])
    expect(settlementPlan(split, { eventId, simplify: false })).toEqual([{ from: 'a', to: 'me', amount: 20000 }, { from: 'b', to: 'a', amount: 10000 }])
    const settled = addSettlement(split, { groupId, eventId, from: 'a', to: 'me', amount: 5000, date: '2026-11-10', note: '' })
    expect(settlementPlan(settled, { eventId, simplify: false })).toEqual([{ from: 'a', to: 'me', amount: 15000 }, { from: 'b', to: 'a', amount: 10000 }])
  })

  it('records payments involving you outside spending and updates balances', () => {
    const { s, groupId, eventId } = world()
    const paid = expense(s, eventId, 'me', 20000, [{ who: 'me', amount: 10000 }, { who: 'a', amount: 10000 }])
    const next = addSettlement(paid, { groupId, eventId: null, from: 'a', to: 'me', amount: 10000, date: '2026-11-10', note: '' })
    expect(next.settlements).toHaveLength(1)
    expect(next.txns.at(-1)).toMatchObject({ type: 'in', amount: 10000, categoryId: 'settlement-in', settlementId: next.settlements[0]?.id })
    expect(monthTotals(next, '2026-11')).toEqual({ income: 0, spent: 10000, unlogged: 0 })
    expect(balances(next, { groupId }).withMe.get('a')).toBe(0)
    expect(personShared(next, 'a').total).toBe(0)
    expect(personShared(next, 'a').byGroup).toEqual([{ groupId, amount: 0 }])
    expect(settlementPlan(next, { groupId })).toEqual([])
  })

  it('matches a member credit only when the plan has an outstanding transfer from them to you', () => {
    const { s, groupId, eventId } = world()
    const paid = expense(s, eventId, 'me', 20000, [{ who: 'me', amount: 10000 }, { who: 'a', amount: 10000 }])
    expect(settlementFromSms(paid, 'Invented a', 5000)).toEqual({ personId: 'a', eventId, groupId, amount: 5000 })
    expect(settlementFromSms(paid, 'Invented a', 10001)).toBeNull()
    expect(settlementFromSms(paid, 'Unknown Bank', 5000)).toBeNull()
  })

  it('rejects overpayment and cannot confuse standalone event settlements', () => {
    const { s, eventId, groupId } = world()
    const paid = expense(s, eventId, 'me', 20000, [{ who: 'me', amount: 10000 }, { who: 'a', amount: 10000 }])
    expect(() => addSettlement(paid, { groupId, eventId, from: 'a', to: 'me', amount: 10001, date: '2026-11-10', note: '' })).toThrow('outstanding')
    const solo = createEvent(s, { name: 'Invented Solo', memberIds: ['b'] })
    expect(() => addSettlement({ ...paid, events: solo.state.events }, { groupId: null, eventId: solo.event.id, from: 'b', to: 'me', amount: 1, date: '2026-11-10', note: '' })).toThrow('outstanding')
  })
})
