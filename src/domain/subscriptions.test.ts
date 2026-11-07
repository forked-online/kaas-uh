import { describe, expect, it } from 'vitest'
import { addDays } from './dates'
import {
  addManualTxn, addSubscription, deleteTxn, emptyState, ingestInbox, logMessage, pendingMessages, toggleSubscription,
} from './ledger'
import {
  dismissSubscriptionSuggestion, markSubscriptionReview, missedSubscriptions, priceChanges, subscriptionReview,
  subscriptionSuggestions, subscriptionWatch, yearlyCost,
} from './subscriptions'
import type { AppState, Subscription } from './types'

const TODAY = '2026-11-07'
const NOW = new Date('2026-11-07T09:00:00').getTime()
const at = (date: string) => new Date(`${date}T12:00:00`).getTime()

const spend = (s: AppState, payee: string, amount: number, date: string) =>
  addManualTxn(s, { type: 'out', amount, categoryId: 'subs', payee, note: '', date })
const series = (s: AppState, payee: string, amount: number, dates: string[]) =>
  dates.reduce((state, date) => spend(state, payee, amount, date), s)
const linked = (s: AppState, sub: Subscription, date: string, amount = sub.amount): AppState => ({
  ...s,
  txns: [...s.txns, { id: `linked-${s.txns.length}`, type: 'out', amount, categoryId: sub.categoryId, payee: sub.name, note: '', date, source: 'manual', subscriptionId: sub.id }],
})
const changed = (s: AppState, sub: Subscription, date: string, oldAmount: number, newAmount: number): AppState => ({
  ...s,
  txns: [...s.txns, { id: `change-${s.txns.length}`, type: 'out', amount: newAmount, categoryId: sub.categoryId, payee: sub.name, note: '', date, source: 'manual', subscriptionId: sub.id, subscriptionPrevAmount: oldAmount }],
})

describe('subscription suggestions', () => {
  it('suggests an untracked pattern without adding it', () => {
    const s = series(emptyState(), 'Invented Music', 19900, ['2026-04-01', '2026-05-01', '2026-05-31'])
    const watch = subscriptionWatch(s, TODAY)
    expect(watch.suggestions).toEqual([
      { key: 'inventedmusic', payee: 'Invented Music', amount: 19900, cycle: 'Monthly', count: 3, lastDate: '2026-05-31', intervalDays: 30 },
    ])
    expect(s.subs).toEqual([])
    expect(s.subDismissals).toEqual([])
  })

  it('stops suggesting once the payee is tracked', () => {
    let s = series(emptyState(), 'Invented Music', 19900, ['2026-04-01', '2026-05-01', '2026-05-31'])
    s = addSubscription(s, { name: 'Invented Music', amount: 19900, cycle: 'Monthly', next: '2026-06-30', categoryId: 'subs', match: 'invented music' })
    expect(subscriptionSuggestions(s, TODAY)).toEqual([])
  })

  it('keeps a dismissed suggestion away until the amount or cycle changes', () => {
    let s = series(emptyState(), 'Invented Music', 19900, ['2026-04-01', '2026-05-01', '2026-05-31'])
    s = dismissSubscriptionSuggestion(s, 'inventedmusic', TODAY)
    expect(s.subDismissals).toEqual([
      { id: s.subDismissals[0]!.id, key: 'inventedmusic', name: 'Invented Music', amount: 19900, cycle: 'Monthly', dismissedAt: TODAY },
    ])
    expect(subscriptionSuggestions(s, TODAY)).toEqual([])

    s = spend(s, 'Invented Music', 19900, '2026-06-30')
    expect(subscriptionSuggestions(s, TODAY)).toEqual([])

    s = spend(s, 'Invented Music', 20900, '2026-07-30')
    const back = subscriptionSuggestions(s, TODAY)
    expect(back).toHaveLength(1)
    expect(back[0]).toMatchObject({ payee: 'Invented Music', amount: 20900, count: 5 })

    const again = dismissSubscriptionSuggestion(s, 'inventedmusic', TODAY)
    expect(again.subDismissals).toHaveLength(1)
    expect(again.subDismissals[0]).toMatchObject({ amount: 20900, cycle: 'Monthly' })
  })

  it('says when two charges are too little history to judge', () => {
    const s = series(emptyState(), 'Invented Letters', 4900, ['2026-04-01', '2026-05-01'])
    const watch = subscriptionWatch(s, TODAY)
    expect(watch.suggestions).toEqual([])
    expect(watch.thin).toEqual([{ key: 'inventedletters', payee: 'Invented Letters', count: 2, intervalDays: 30 }])
    expect(watch.considered).toBe(2)
  })
})

describe('price changes', () => {
  it('alerts with the old and new amount, and keeps the old one on the entry', () => {
    let s = addSubscription(emptyState(), { name: 'Invented Stream', amount: 19900, cycle: 'Monthly', next: '2026-10-05', categoryId: 'subs', match: 'inventedstream' })
    s = ingestInbox(s, [{ id: '1', address: 'VM-HDFCBK', body: 'Rs 249.00 debited from a/c XX4821 to invented.stream@okaxis. UPI Ref 631188200451.', date: NOW }], NOW).state
    s = logMessage(s, pendingMessages(s)[0]!.id, { kind: 'subscription', subscriptionId: s.subs[0]!.id, note: '' })

    expect(s.subs[0]!.amount).toBe(24900)
    expect(s.txns[0]).toMatchObject({ amount: 24900, subscriptionPrevAmount: 19900 })
    expect(priceChanges(s)).toEqual([
      { subscriptionId: s.subs[0]!.id, name: 'Invented Stream', oldAmount: 19900, newAmount: 24900, date: TODAY, txnId: s.txns[0]!.id },
    ])
  })

  it('goes quiet when the entry carrying the change is deleted', () => {
    let s = addSubscription(emptyState(), { name: 'Invented Stream', amount: 19900, cycle: 'Monthly', next: '2026-10-05', categoryId: 'subs', match: 'inventedstream' })
    s = ingestInbox(s, [{ id: '1', address: 'VM-HDFCBK', body: 'Rs 249.00 debited from a/c XX4821 to invented.stream@okaxis. UPI Ref 631188200451.', date: NOW }], NOW).state
    s = logMessage(s, pendingMessages(s)[0]!.id, { kind: 'subscription', subscriptionId: s.subs[0]!.id, note: '' })
    s = deleteTxn(s, s.txns[0]!.id)
    expect(s.subs[0]!.amount).toBe(19900)
    expect(priceChanges(s)).toEqual([])
  })

  it('keeps the alert for 45 days and then leaves only the detail data', () => {
    const base = addSubscription(emptyState(), { name: 'Invented Stream', amount: 19900, cycle: 'Monthly', next: '2026-10-05', categoryId: 'subs', match: 'inventedstream' })
    const sub = base.subs[0]!
    const atLimit = changed(base, sub, '2026-09-23', 19900, 24900)
    expect(subscriptionWatch(atLimit, TODAY).priceChanges).toHaveLength(1)

    const tooOld = changed(base, sub, '2026-09-22', 19900, 24900)
    expect(subscriptionWatch(tooOld, TODAY).priceChanges).toEqual([])
    expect(priceChanges(tooOld)).toEqual([
      { subscriptionId: sub.id, name: 'Invented Stream', oldAmount: 19900, newAmount: 24900, date: '2026-09-22', txnId: tooOld.txns[0]!.id },
    ])
  })
})

describe('missed payments', () => {
  it('flags a charge that never appeared, and clears when it is logged', () => {
    let s = addSubscription(emptyState(), { name: 'Invented Gym', amount: 49900, cycle: 'Monthly', next: '2026-10-05', categoryId: 'subs', match: 'inventedgym' })
    const sub = s.subs[0]!
    expect(missedSubscriptions(s, TODAY)).toEqual([
      { subscriptionId: sub.id, name: 'Invented Gym', amount: 49900, expected: '2026-10-05', daysLate: 33 },
    ])
    s = linked(s, sub, '2026-10-05')
    expect(missedSubscriptions(s, TODAY)).toEqual([])
  })

  it('does not flag a paused subscription', () => {
    let s = addSubscription(emptyState(), { name: 'Invented Gym', amount: 49900, cycle: 'Monthly', next: '2026-10-05', categoryId: 'subs', match: 'inventedgym' })
    s = toggleSubscription(s, s.subs[0]!.id)
    expect(missedSubscriptions(s, TODAY)).toEqual([])
  })
})

describe('still using this review', () => {
  it('adds up a year of charges', () => {
    expect(yearlyCost({ id: 'a', name: 'A', amount: 19900, cycle: 'Monthly', next: TODAY, anchorDay: 1, categoryId: 'subs', match: 'a', active: true })).toBe(238800)
    expect(yearlyCost({ id: 'b', name: 'B', amount: 499000, cycle: 'Yearly', next: TODAY, anchorDay: 1, categoryId: 'subs', match: 'b', active: true })).toBe(499000)
  })

  it('waits for one payment, then asks again after 90 days', () => {
    let s = addSubscription(emptyState(), { name: 'Invented Music', amount: 19900, cycle: 'Monthly', next: '2026-05-01', categoryId: 'subs', match: 'inventedmusic' })
    expect(subscriptionReview(s, TODAY).due).toBe(false)
    s = linked(s, s.subs[0]!, '2026-05-01')
    const first = subscriptionReview(s, TODAY)
    expect(first.due).toBe(true)
    expect(first.yearly).toBe(238800)
    expect(first.items).toEqual([{ subscriptionId: s.subs[0]!.id, name: 'Invented Music', yearly: 238800, lastPaid: '2026-05-01', payments: 1 }])

    s = markSubscriptionReview(s, TODAY)
    expect(s.settings.subReviewAt).toBe(addDays(TODAY, 90))
    expect(subscriptionReview(s, TODAY).due).toBe(false)
    expect(subscriptionReview(s, addDays(TODAY, 90)).due).toBe(true)
  })
})
