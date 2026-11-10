import { diffDays, isDate, localDate } from './dates'
import type { Cycle, Txn } from './types'

/** The fields the detector needs. Keep it narrow so Foresight can pass any payment history. */
export type RecurringTxn = Pick<Txn, 'payee' | 'amount' | 'date' | 'type' | 'categoryId' | 'cashKind'>

export interface RecurringPattern {
  /** Normalized payee, stable across message wording changes. */
  key: string
  /** The most recent payee text, for showing. */
  payee: string
  /** The latest amount in paise. */
  amount: number
  cycle: Cycle
  /** Payments the pattern is based on. */
  count: number
  lastDate: string
  /** Mean days between charges, rounded. */
  intervalDays: number
}

/** A payee with two monthly-looking charges, which is not enough to suggest anything yet. */
export interface ThinPattern {
  key: string
  payee: string
  count: number
  intervalDays: number
}

export interface RecurringDetection {
  patterns: RecurringPattern[]
  thin: ThinPattern[]
  /** Payments that could be judged: money out, not cash or lent, with a named payee. */
  considered: number
}

export const normalizePayee = (payee: string) => payee.toLowerCase().replace(/[^a-z0-9]/g, '')

export const MONTHLY_PAYMENTS = 3
export const YEARLY_PAYMENTS = 2

const MONTHLY = { min: 26, max: 35, spread: 8, count: MONTHLY_PAYMENTS }
const YEARLY = { min: 320, max: 410, spread: 45, count: YEARLY_PAYMENTS }
const JUDGED_PAYMENTS = 6
const MAX_KEY = 80
const AMOUNT_TOLERANCE = 0.1

interface Payment { date: string; amount: number; payee: string }

const similarAmount = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, Math.round(Math.max(a, b) * AMOUNT_TOLERANCE))

/** No spread arguments, so a long history cannot overflow the call stack. */
function regular(diffs: readonly number[], min: number, max: number, spread: number): boolean {
  let low = Infinity
  let high = -Infinity
  for (const days of diffs) {
    if (days < min || days > max) return false
    if (days < low) low = days
    if (days > high) high = days
  }
  return high - low <= spread
}

const recentAmountsSimilar = (payments: readonly Payment[], count: number) =>
  payments.slice(-count).every((p) => similarAmount(p.amount, payments.at(-1)!.amount))

const meanInterval = (diffs: readonly number[]) => Math.round(diffs.reduce((sum, days) => sum + days, 0) / diffs.length)

/** Repeats that are regular enough to suggest a subscription: monthly needs three charges, yearly two. */
export function detectRecurring(txns: readonly RecurringTxn[], today = localDate()): RecurringDetection {
  const groups = new Map<string, Payment[]>()
  let considered = 0
  for (const t of txns) {
    if (t.type !== 'out' || t.categoryId === 'lent' || t.categoryId === 'settlement-out' || t.cashKind) continue
    if (!Number.isSafeInteger(t.amount) || t.amount <= 0 || !isDate(t.date) || t.date > today) continue
    const payee = t.payee.trim()
    const key = normalizePayee(payee)
    if (!payee || payee.toLowerCase() === 'unknown payee' || key.length < 3 || key.length > MAX_KEY) continue
    considered++
    const list = groups.get(key) ?? []
    list.push({ date: t.date, amount: t.amount, payee })
    groups.set(key, list)
  }

  const patterns: RecurringPattern[] = []
  const thin: ThinPattern[] = []
  for (const [key, list] of groups) {
    // Two charges on one day are one payment for this purpose, and would otherwise make a zero-day interval.
    const byDate = new Map<string, Payment>()
    for (const payment of list) {
      const seen = byDate.get(payment.date)
      if (!seen || payment.amount > seen.amount) byDate.set(payment.date, payment)
    }
    const payments = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
    // An old pause should not hide a plan that has been regular since. Judge only the latest few charges.
    const judged = payments.slice(-JUDGED_PAYMENTS)
    if (judged.length < 2) continue
    const diffs = judged.slice(1).map((payment, i) => diffDays(payment.date, judged[i]!.date))
    const last = judged.at(-1)!
    const monthly = judged.length >= MONTHLY.count && regular(diffs, MONTHLY.min, MONTHLY.max, MONTHLY.spread) && recentAmountsSimilar(judged, MONTHLY.count)
    const yearly = !monthly && regular(diffs, YEARLY.min, YEARLY.max, YEARLY.spread) && recentAmountsSimilar(judged, YEARLY.count)
    if (monthly || yearly) {
      patterns.push({
        key, payee: last.payee, amount: last.amount, cycle: monthly ? 'Monthly' : 'Yearly',
        count: judged.length, lastDate: last.date, intervalDays: meanInterval(diffs),
      })
      continue
    }
    if (judged.length === 2 && regular(diffs, MONTHLY.min, MONTHLY.max, MONTHLY.spread) && recentAmountsSimilar(judged, 2)) {
      thin.push({ key, payee: last.payee, count: 2, intervalDays: meanInterval(diffs) })
    }
  }

  const latestFirst = (a: { lastDate: string; key: string }, b: { lastDate: string; key: string }) => b.lastDate.localeCompare(a.lastDate) || a.key.localeCompare(b.key)
  patterns.sort(latestFirst)
  thin.sort((a, b) => a.key.localeCompare(b.key))
  return { patterns, thin, considered }
}
