import { addDays, diffDays, isDate, localDate } from './dates'
import { detectRecurring, normalizePayee, type RecurringPattern, type ThinPattern } from './recurring'
import type { AppState, Subscription } from './types'

export const REVIEW_EVERY_DAYS = 90
export const PRICE_ALERT_DAYS = 45
export const MAX_DISMISSALS = 100

export interface PriceChange {
  subscriptionId: string
  name: string
  oldAmount: number
  newAmount: number
  date: string
  txnId: string
}

export interface MissedPayment {
  subscriptionId: string
  name: string
  amount: number
  expected: string
  daysLate: number
}

export interface ReviewItem {
  subscriptionId: string
  name: string
  yearly: number
  lastPaid: string | null
  payments: number
}

export interface SubscriptionReview {
  /** A review needs at least one charge seen, then repeats every REVIEW_EVERY_DAYS. */
  due: boolean
  yearly: number
  items: ReviewItem[]
}

export interface SubscriptionWatch {
  suggestions: RecurringPattern[]
  thin: ThinPattern[]
  considered: number
  priceChanges: PriceChange[]
  missed: MissedPayment[]
  review: SubscriptionReview
}

export const yearlyCost = (x: Subscription) => x.amount * (x.cycle === 'Yearly' ? 1 : 12)

const covered = (s: AppState, key: string) => s.subs.some((x) => {
  const match = normalizePayee(x.match)
  return match !== '' && key.includes(match)
})

function dismissed(dismissals: AppState['subDismissals'], pattern: RecurringPattern): boolean {
  return dismissals.some((d) => d.key === pattern.key && d.amount === pattern.amount && d.cycle === pattern.cycle)
}

/** Repeats that are not tracked yet. Pure: nothing is added until the user accepts one. */
export function subscriptionSuggestions(s: AppState, today = localDate()): RecurringPattern[] {
  return detectRecurring(s.txns, today).patterns.filter((p) => !covered(s, p.key) && !dismissed(s.subDismissals, p))
}

/** Accepted patterns become subscriptions elsewhere. Dismissing keeps this payee's latest amount and cycle out of suggestions. */
export function dismissSubscriptionSuggestion(s: AppState, key: string, today = localDate()): AppState {
  const pattern = subscriptionSuggestions(s, today).find((p) => p.key === key)
  if (!pattern) throw new Error('This suggestion is no longer here')
  const existing = s.subDismissals.some((d) => d.key === key)
  if (!existing && s.subDismissals.length >= MAX_DISMISSALS) throw new Error(`You can dismiss up to ${MAX_DISMISSALS} suggestions`)
  const record = { id: crypto.randomUUID(), key, name: pattern.payee.slice(0, 500), amount: pattern.amount, cycle: pattern.cycle, dismissedAt: today }
  return { ...s, subDismissals: [...s.subDismissals.filter((d) => d.key !== key), record] }
}

/** The latest price change per subscription, read from the entry that recorded the old amount. */
export function priceChanges(s: AppState): PriceChange[] {
  const subs = new Map(s.subs.map((x) => [x.id, x]))
  const latest = new Map<string, PriceChange>()
  for (const t of s.txns) {
    if (!t.subscriptionId || typeof t.subscriptionPrevAmount !== 'number' || !Number.isSafeInteger(t.amount) || t.subscriptionPrevAmount === t.amount) continue
    if (!Number.isSafeInteger(t.subscriptionPrevAmount)) continue
    const sub = subs.get(t.subscriptionId)
    if (!sub) continue
    const found = latest.get(sub.id)
    if (!found || found.date < t.date) latest.set(sub.id, {
      subscriptionId: sub.id, name: sub.name, oldAmount: t.subscriptionPrevAmount, newAmount: t.amount, date: t.date, txnId: t.id,
    })
  }
  return [...latest.values()].sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name))
}

/** A price change is worth an alert for 45 days. The detail screen still reads the full list. */
const recentPriceChanges = (s: AppState, today: string) => priceChanges(s).filter((x) => {
  const age = diffDays(today, x.date)
  return Number.isFinite(age) && age >= 0 && age <= PRICE_ALERT_DAYS
})

/** Active subscriptions whose expected charge date has passed with no linked payment on or after it. */
export function missedSubscriptions(s: AppState, today = localDate()): MissedPayment[] {
  const paid = new Map<string, string>()
  for (const t of s.txns) {
    if (!t.subscriptionId || !isDate(t.date)) continue
    const seen = paid.get(t.subscriptionId)
    if (!seen || t.date > seen) paid.set(t.subscriptionId, t.date)
  }
  const missed: MissedPayment[] = []
  for (const x of s.subs) {
    if (!x.active || !isDate(x.next)) continue
    const daysLate = diffDays(today, x.next)
    if (!Number.isFinite(daysLate) || daysLate <= 0) continue
    const payment = paid.get(x.id)
    if (payment && payment >= x.next) continue
    missed.push({ subscriptionId: x.id, name: x.name, amount: x.amount, expected: x.next, daysLate })
  }
  return missed.sort((a, b) => a.expected.localeCompare(b.expected) || a.name.localeCompare(b.name))
}

export function subscriptionReview(s: AppState, today = localDate()): SubscriptionReview {
  const lastPaid = new Map<string, string>()
  const payments = new Map<string, number>()
  for (const t of s.txns) {
    if (!t.subscriptionId) continue
    payments.set(t.subscriptionId, (payments.get(t.subscriptionId) ?? 0) + 1)
    const seen = lastPaid.get(t.subscriptionId)
    if (!seen || t.date > seen) lastPaid.set(t.subscriptionId, t.date)
  }
  const items = s.subs.filter((x) => x.active).map((x) => ({
    subscriptionId: x.id, name: x.name, yearly: yearlyCost(x),
    lastPaid: lastPaid.get(x.id) ?? null, payments: payments.get(x.id) ?? 0,
  })).sort((a, b) => b.yearly - a.yearly || a.name.localeCompare(b.name))
  const next = s.settings.subReviewAt
  const due = items.some((item) => item.payments > 0) && (next === null || !isDate(next) || next <= today)
  return { due, yearly: items.reduce((sum, item) => sum + item.yearly, 0), items }
}

export function markSubscriptionReview(s: AppState, today = localDate()): AppState {
  if (!s.subs.some((x) => x.active)) throw new Error('No subscriptions to review')
  return { ...s, settings: { ...s.settings, subReviewAt: addDays(today, REVIEW_EVERY_DAYS) } }
}

export function subscriptionWatch(s: AppState, today = localDate()): SubscriptionWatch {
  const detection = detectRecurring(s.txns, today)
  return {
    suggestions: detection.patterns.filter((p) => !covered(s, p.key) && !dismissed(s.subDismissals, p)),
    thin: detection.thin.filter((p) => !covered(s, p.key)),
    considered: detection.considered,
    priceChanges: recentPriceChanges(s, today),
    missed: missedSubscriptions(s, today),
    review: subscriptionReview(s, today),
  }
}
