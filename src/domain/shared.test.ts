import { describe, expect, it } from 'vitest'
import { calendarDays } from './calendar'
import { createEvent, createGroup, deleteEvent, setEventMembers } from './events'
import { addManualTxn, categorySpend, deleteTxn, emptyState, ingestInbox, linkRefund, monthTotals, refundCandidates } from './ledger'
import { payeeHistory } from './payees'
import { deletePerson, mergePeople, personTotals } from './people'
import { detectRecurring } from './recurring'
import {
  addSharedExpense, balances, deleteSharedExpense, editSharedExpense, exactLeft, groupSummary, MAX_SHARED_EXPENSES, myShare, personShared, splitEqual, splitShares, validateExact,
  type ExpenseInput,
} from './shared'
import type { AppState, Person, SharedExpense } from './types'

// Invented values only.
const TODAY = '2026-11-07'
const person = (id: string): Person => ({ id, name: `Invented ${id}`, phone: null, archivedAt: null })

/** A group with a, b, c and an event in it with the same members. */
function world(): { s: AppState; eventId: string; groupId: string } {
  const base: AppState = { ...emptyState(), people: ['a', 'b', 'c', 'd'].map(person) }
  const g = createGroup(base, 'Invented Trip', ['a', 'b', 'c'])
  const e = createEvent(g.state, { name: 'Invented Dinner', groupId: g.group.id })
  return { s: e.state, eventId: e.event.id, groupId: g.group.id }
}
const input = (eventId: string, extra: Partial<ExpenseInput> = {}): ExpenseInput => ({
  eventId, paidBy: 'me', total: 600000, date: TODAY, payee: 'Invented Restaurant', note: '', method: 'equal', categoryId: 'food',
  participants: [{ who: 'me' }, { who: 'a' }, { who: 'b' }, { who: 'c' }], ...extra,
})
const amounts = (x: SharedExpense) => Object.fromEntries(x.shares.map((sh) => [sh.who, sh.amount]))

/** Deterministic PRNG (mulberry32), so a failing property run can be replayed. */
function prng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('split rules', () => {
  it('gives ₹1 among 3 as 34, 33, 33 with the payer first', () => {
    expect(splitEqual(100, ['me', 'a', 'b'], 'me')).toEqual([34, 33, 33])
    expect(splitEqual(100, ['me', 'a', 'b'], 'b')).toEqual([33, 33, 34])
  })

  it('gives remainders in the given order when the payer takes no part', () => {
    expect(splitEqual(101, ['a', 'b', 'c'], 'me')).toEqual([34, 34, 33])
  })

  it('splits by shares with the largest remainder, ties to the payer first', () => {
    expect(splitShares(1000, [1, 2, 1], ['me', 'a', 'b'], 'me')).toEqual([250, 500, 250])
    expect(splitShares(100, [1, 1, 1], ['me', 'a', 'b'], 'b')).toEqual([33, 33, 34])
    // 7 × 2/3 = 4.67 and 7 × 1/3 = 2.33: the larger remainder wins the paisa.
    expect(splitShares(7, [2, 1], ['a', 'b'], 'b')).toEqual([5, 2])
  })

  it('states what is left, positive or negative, for an exact split', () => {
    expect(exactLeft(1000, [300, 300])).toBe(400)
    expect(() => validateExact(1000, [300, 300])).toThrow('₹4 left')
    expect(() => validateExact(1000, [800, 300])).toThrow('₹1 over')
    expect(() => validateExact(1000, [700, 300])).not.toThrow()
  })

  it('holds its properties over random splits', () => {
    const random = prng(20261107)
    const int = (n: number) => Math.floor(random() * n)
    for (let run = 0; run < 2000; run++) {
      const n = 1 + int(12)
      const order = ['me', ...Array.from({ length: n - 1 }, (_, i) => `p${i}`)]
      const payer = random() < 0.2 ? 'outside' : order[int(n)]!
      const total = 1 + int(random() < 0.5 ? 200 : 10_000_000)
      const equal = splitEqual(total, order, payer)
      expect(equal.reduce((a, b) => a + b, 0)).toBe(total)
      expect(Math.min(...equal)).toBeGreaterThanOrEqual(0)
      expect(Math.max(...equal) - Math.min(...equal)).toBeLessThanOrEqual(1)
      const weights = order.map(() => 1 + int(10))
      const byShares = splitShares(total, weights, order, payer)
      expect(byShares.reduce((a, b) => a + b, 0)).toBe(total)
      expect(Math.min(...byShares)).toBeGreaterThanOrEqual(0)
      const weightSum = weights.reduce((a, b) => a + b, 0)
      byShares.forEach((x, i) => expect(Math.abs(x - (total * weights[i]!) / weightSum)).toBeLessThan(1))
    }
  })
})

describe('adding a shared expense', () => {
  it('makes only your share an entry: ₹6,000 for 4 shows ₹1,500', () => {
    const { s, eventId, groupId } = world()
    const { state, expense } = addSharedExpense(s, input(eventId))
    expect(amounts(expense)).toEqual({ me: 150000, a: 150000, b: 150000, c: 150000 })
    expect(state.txns).toHaveLength(1)
    expect(state.txns[0]).toMatchObject({ type: 'out', amount: 150000, categoryId: 'food', payee: 'Invented Restaurant', date: TODAY, source: 'manual', sharedExpenseId: expense.id })
    expect(expense.txnId).toBe(state.txns[0]!.id)
    expect(monthTotals(state, '2026-11').spent).toBe(150000)
  })

  it('counts your share as spending at once when a friend paid, touching no cash', () => {
    const { s, eventId } = world()
    const { state } = addSharedExpense(s, input(eventId, { paidBy: 'a', method: 'exact', participants: [{ who: 'me', amount: 100000 }, { who: 'a', amount: 500000 }] }))
    expect(state.txns).toHaveLength(1)
    expect(state.txns[0]?.amount).toBe(100000)
    expect(state.txns[0]?.cashKind).toBeUndefined()
    expect(monthTotals(state, '2026-11').spent).toBe(100000)
  })

  it('makes no entry when you take no part', () => {
    const { s, eventId } = world()
    const { state, expense } = addSharedExpense(s, input(eventId, { participants: [{ who: 'a' }, { who: 'b' }] }))
    expect(expense.txnId).toBeNull()
    expect(state.txns).toEqual([])
    expect(balances(state, { eventId }).withMe).toEqual(new Map([['a', 300000], ['b', 300000]]))
  })

  it('allows a payer who is left out of the split', () => {
    const { s, eventId } = world()
    const { state, expense } = addSharedExpense(s, input(eventId, { paidBy: 'c', participants: [{ who: 'me' }, { who: 'a' }] }))
    expect(amounts(expense)).toEqual({ me: 300000, a: 300000 })
    const b = balances(state, { eventId })
    expect(b.withMe.get('c')).toBe(-300000)
    expect(b.net).toEqual(new Map([['c', 600000], ['me', -300000], ['a', -300000]]))
  })

  it('works for an event with only you', () => {
    const { s } = world()
    const solo = createEvent(s, { name: 'Invented Solo' })
    const { state } = addSharedExpense(solo.state, input(solo.event.id, { total: 100, participants: [{ who: 'me' }] }))
    expect(state.txns[0]?.amount).toBe(100)
    expect([...balances(state, { eventId: solo.event.id }).net.values()].every((v) => v === 0)).toBe(true)
  })

  it('keeps an expense in another month, or in the future, in its own month', () => {
    const { s, eventId } = world()
    const past = addSharedExpense(s, input(eventId, { date: '2026-09-15' })).state
    const future = addSharedExpense(past, input(eventId, { date: '2027-01-02' })).state
    expect(monthTotals(future, '2026-09').spent).toBe(150000)
    expect(monthTotals(future, '2027-01').spent).toBe(150000)
    expect(monthTotals(future, '2026-11').spent).toBe(0)
  })

  it('changes no earlier expense when a member is added later', () => {
    const { s, eventId } = world()
    const { state, expense } = addSharedExpense(s, input(eventId))
    const later = setEventMembers(state, eventId, ['a', 'b', 'c', 'd'])
    expect(later.sharedExpenses).toEqual(state.sharedExpenses)
    expect(later.txns).toEqual(state.txns)
    expect(amounts(later.sharedExpenses[0]!)).toEqual(amounts(expense))
  })

  it('blocks a wrong exact split with the amount left', () => {
    const { s, eventId } = world()
    expect(() => addSharedExpense(s, input(eventId, { method: 'exact', participants: [{ who: 'me', amount: 100000 }, { who: 'a', amount: 200000 }] }))).toThrow('₹3,000 left')
  })

  it.each([
    ['someone outside the event', { participants: [{ who: 'me' }, { who: 'd' }] }],
    ['a payer outside the event', { paidBy: 'd' }],
    ['nobody', { participants: [] }],
    ['the same person twice', { participants: [{ who: 'a' }, { who: 'a' }] }],
    ['a zero total', { total: 0 }],
    ['a fractional total', { total: 10.5 }],
    ['a negative exact amount', { method: 'exact' as const, participants: [{ who: 'me', amount: -100 }, { who: 'a', amount: 600100 }] }],
    ['a zero weight', { method: 'shares' as const, participants: [{ who: 'me', weight: 0 }, { who: 'a', weight: 1 }] }],
    ['a made-up date', { date: '2026-02-30' }],
    ['an income category', { categoryId: 'sal' }],
    ['an unknown event', { eventId: 'nope' }],
  ])('rejects %s', (_name, extra) => {
    const { s, eventId } = world()
    expect(() => addSharedExpense(s, input(eventId, extra as Partial<ExpenseInput>))).toThrow()
  })

  it('stops at the limit', () => {
    const { s, eventId } = world()
    const full = { ...s, sharedExpenses: Array.from({ length: MAX_SHARED_EXPENSES }, (_, i) => ({ ...addSharedExpense(s, input(eventId)).expense, id: `x${i}` })) }
    expect(() => addSharedExpense(full, input(eventId))).toThrow(`${MAX_SHARED_EXPENSES}`)
  })
})

describe('editing and deleting', () => {
  it('updates, removes and recreates your share entry', () => {
    const { s, eventId } = world()
    const { state, expense } = addSharedExpense(s, input(eventId))
    const bigger = editSharedExpense(state, expense.id, { ...input(eventId), total: 800000 })
    expect(bigger.txns).toHaveLength(1)
    expect(bigger.txns[0]).toMatchObject({ id: expense.txnId, amount: 200000 })
    const without = editSharedExpense(bigger, expense.id, { ...input(eventId), participants: [{ who: 'a' }, { who: 'b' }] })
    expect(without.txns).toEqual([])
    expect(without.sharedExpenses[0]?.txnId).toBeNull()
    const back = editSharedExpense(without, expense.id, { ...input(eventId), categoryId: 'fun' })
    expect(back.txns).toHaveLength(1)
    expect(back.txns[0]).toMatchObject({ amount: 150000, categoryId: 'fun', sharedExpenseId: expense.id })
    expect(back.sharedExpenses[0]?.txnId).toBe(back.txns[0]?.id)
  })

  it('keeps people who left the event editable on an old expense', () => {
    const { s, eventId } = world()
    const { state, expense } = addSharedExpense(s, input(eventId))
    const left = setEventMembers(state, eventId, ['a', 'b'])
    expect(() => editSharedExpense(left, expense.id, { ...input(eventId), note: 'edited' })).not.toThrow()
  })

  it('deletes the whole expense from its share entry, and from the expense', () => {
    const { s, eventId } = world()
    const { state, expense } = addSharedExpense(s, input(eventId))
    const viaEntry = deleteTxn(state, expense.txnId!)
    expect(viaEntry.sharedExpenses).toEqual([])
    expect(viaEntry.txns).toEqual([])
    expect(deleteSharedExpense(state, expense.id)).toEqual(viaEntry)
  })

  it('returns a linked message to review when the expense is deleted', () => {
    const { s, eventId } = world()
    const inbox = ingestInbox(s, [{ id: 'n1', address: 'XX-FAKEBK', body: 'Rs 6000 debited from a/c XX0000 to invented@upi Ref 000000000009', date: new Date(`${TODAY}T12:00:00`).getTime() }], Date.now()).state
    const message = inbox.messages[0]!
    const { state, expense } = addSharedExpense(inbox, { ...input(eventId), messageId: message.id })
    expect(state.messages[0]?.status).toBe('logged')
    expect(state.txns[0]).toMatchObject({ source: 'sms', messageId: message.id })
    expect(deleteTxn(state, expense.txnId!).messages[0]?.status).toBe('pending')
    expect(deleteSharedExpense(state, expense.id).messages[0]?.status).toBe('pending')
  })

  it('keeps an event with expenses, and a person in one, from being deleted', () => {
    const { s, eventId } = world()
    const solo = createEvent(s, { name: 'Invented Solo', memberIds: ['d'] })
    const { state } = addSharedExpense(solo.state, input(solo.event.id, { participants: [{ who: 'me' }], paidBy: 'd' }))
    expect(() => deleteEvent(state, solo.event.id)).toThrow('Archive')
    expect(deleteEvent(state, eventId).events).toHaveLength(1)
    const noMember = setEventMembers(state, solo.event.id, [])
    expect(() => deletePerson(noMember, 'd')).toThrow('Archive')
  })

  it('merges two people in one expense into one share, keeping the total', () => {
    const { s, eventId } = world()
    const { state, expense } = addSharedExpense(s, input(eventId, { paidBy: 'b' }))
    const merged = mergePeople(state, 'a', 'b')
    const x = merged.sharedExpenses[0]!
    expect(x.paidBy).toBe('a')
    expect(amounts(x)).toEqual({ me: 150000, a: 300000, c: 150000 })
    expect(x.shares.reduce((sum, sh) => sum + sh.amount, 0)).toBe(expense.total)
    expect(balances(merged, { eventId }).withMe.get('a')).toBe(-150000)
  })
})

describe('balances', () => {
  it('nets each person against you and across the group', () => {
    const { s, eventId, groupId } = world()
    const one = addSharedExpense(s, input(eventId)).state
    const two = addSharedExpense(one, input(eventId, { paidBy: 'a', total: 300000, method: 'exact', participants: [{ who: 'me', amount: 100000 }, { who: 'b', amount: 200000 }] })).state
    const event = balances(two, { eventId })
    expect(event.withMe).toEqual(new Map([['a', 150000 - 100000], ['b', 150000], ['c', 150000]]))
    // You paid 6,000 and owe 1,000: you are owed 4,500 - 1,000. a is owed 3,000 and owes 1,500.
    expect(event.net).toEqual(new Map([['me', 350000], ['a', 150000], ['b', -350000], ['c', -150000]]))
    expect(balances(two, { groupId })).toEqual(event)
    expect(balances(two)).toEqual(event)
    expect(balances(two, { groupId: 'other' }).net.size).toBe(0)
  })

  it('sums to zero over random expenses', () => {
    const random = prng(7)
    const int = (n: number) => Math.floor(random() * n)
    let { s, eventId } = world()
    const everyone = ['me', 'a', 'b', 'c']
    for (let i = 0; i < 300; i++) {
      const who = everyone.filter(() => random() < 0.7)
      if (!who.length) continue
      const method = (['equal', 'shares', 'exact'] as const)[int(3)]!
      const total = 1 + int(5_000_000)
      const cut = splitEqual(total, who, 'me')
      s = addSharedExpense(s, input(eventId, {
        paidBy: everyone[int(4)]!, total, method,
        participants: who.map((w, j) => ({ who: w, weight: 1 + int(5), amount: cut[j] })),
      })).state
      const b = balances(s, { eventId })
      expect([...b.net.values()].reduce((a, v) => a + v, 0)).toBe(0)
      // What others owe you, net, is what you are owed in the group.
      expect([...b.withMe.values()].reduce((a, v) => a + v, 0)).toBe(b.net.get('me') ?? 0)
    }
  })

  it('shows a person their shared balance by event and for life, beside their debts', () => {
    const { s, eventId, groupId } = world()
    const other = createEvent(s, { name: 'Invented Lunch', memberIds: ['a'] })
    const one = addSharedExpense(other.state, input(eventId)).state
    const two = addSharedExpense(one, input(other.event.id, { paidBy: 'a', total: 1000, participants: [{ who: 'me' }, { who: 'a' }] })).state
    expect(personShared(two, 'a')).toEqual({ byEvent: [{ eventId: other.event.id, amount: -500 }], byGroup: [{ groupId, amount: 150000 }], total: 149500 })
    expect(personTotals(two, 'a')).toEqual({ lent: 0, repaid: 0, left: 0, debts: 0, shared: 149500, combined: 149500 })
  })
})

describe('group summary', () => {
  it("separates the whole group's cost from your spending and totals by event, member and category", () => {
    const { s, eventId, groupId } = world()
    const one = addSharedExpense(s, input(eventId)).state
    const two = addSharedExpense(one, input(eventId, { total: 300000, method: 'exact', participants: [{ who: 'me', amount: 100000 }, { who: 'a', amount: 100000 }, { who: 'b', amount: 100000 }], categoryId: 'fun' })).state
    expect(groupSummary(two, groupId)).toEqual({
      total: 900000, myShare: 250000,
      byEvent: [{ eventId, total: 900000, myShare: 250000 }],
      byMember: [{ personId: 'a', share: 250000 }, { personId: 'b', share: 250000 }, { personId: 'c', share: 150000 }],
      byCategory: [{ categoryId: 'food', amount: 150000 }, { categoryId: 'fun', amount: 100000 }],
    })
  })
})

describe('readers count your share once', () => {
  const shared = () => {
    const { s, eventId } = world()
    return addSharedExpense(s, input(eventId, { payee: 'Invented Club', categoryId: 'fun' })).state
  }

  it('in month totals, category spend and the calendar', () => {
    const s = shared()
    expect(monthTotals(s, '2026-11').spent).toBe(150000)
    expect(categorySpend(s, 'fun', '2026-11')).toBe(150000)
    expect(calendarDays(s, '2026-11', TODAY).find((d) => d.date === TODAY)?.spent).toBe(150000)
  })

  it('on the payee page', () => {
    const h = payeeHistory(shared(), 'Invented Club')
    expect([h.count, h.spent]).toEqual([1, 150000])
  })

  it('in recurring detection, as one payment of your share', () => {
    let s = shared()
    for (const date of ['2026-09-07', '2026-10-07']) s = addSharedExpense(s, input(s.events[0]!.id, { payee: 'Invented Club', categoryId: 'fun', date })).state
    const found = detectRecurring(s.txns, TODAY)
    expect(found.considered).toBe(3)
    expect(found.patterns[0]).toMatchObject({ amount: 150000, count: 3 })
  })

  it('never as a refund purchase', () => {
    const s = addManualTxn(shared(), { type: 'in', amount: 100, categoryId: 'refund', payee: 'Invented Club', note: '', date: TODAY })
    const refund = s.txns.find((t) => t.type === 'in')!
    const share = s.txns.find((t) => t.sharedExpenseId)!
    expect(refundCandidates(s, refund)).toEqual([])
    expect(() => linkRefund(s, refund.id, share.id)).toThrow()
  })

  it('myShare reads your part of an expense', () => {
    const s = shared()
    expect(myShare(s.sharedExpenses[0]!)).toBe(150000)
  })
})
