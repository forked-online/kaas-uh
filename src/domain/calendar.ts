import { localDate } from './dates'
import { spendingByDay, unloggedByDay } from './ledger'
import type { AppState } from './types'

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

/** Every date from the 1st to the last day of a calendar month. Empty for anything that isn't YYYY-MM. */
export function monthDays(month: string): string[] {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return []
  const year = Number(month.slice(0, 4))
  const number = Number(month.slice(5, 7))
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const count = number === 2 && leap ? 29 : DAYS_IN_MONTH[number - 1]!
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
}

export interface CalendarDay {
  date: string
  /** Paise spent on this day, using monthTotals' definition and net of linked refunds. */
  spent: number
  /** Pending money out on this day, in paise, also using monthTotals' exclusions. */
  unlogged: number
  /** False before Kaasu had any data, so such a day can never count as no-spend. */
  tracked: boolean
  /** A settled day with no spending and no unlogged payment. */
  noSpend: boolean
}

const isDay = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text)
const dayOfMs = (ms: number): string | null => {
  if (!Number.isSafeInteger(ms) || ms < 0) return null
  const date = localDate(new Date(ms))
  return isDay(date) ? date : null
}

/**
 * The first day Kaasu could have seen money move: the chosen SMS start point, or the earliest entry, message or bill.
 * Null when there is no evidence at all. Days before it are not judged, because nothing was watching.
 */
export function trackingStart(s: AppState): string | null {
  const dates: string[] = []
  if (s.settings.smsStartMs !== null) {
    const date = dayOfMs(s.settings.smsStartMs)
    if (date) dates.push(date)
  }
  for (const t of s.txns) if (isDay(t.date)) dates.push(t.date)
  for (const m of s.messages) {
    const date = dayOfMs(m.receivedAt)
    if (date) dates.push(date)
  }
  for (const b of s.bills) {
    const date = dayOfMs(b.receivedAt)
    if (date) dates.push(date)
  }
  return dates.length ? dates.reduce((first, date) => (date < first ? date : first)) : null
}

export function calendarDays(s: AppState, month: string, today = localDate()): CalendarDay[] {
  const start = trackingStart(s)
  const spent = spendingByDay(s, month)
  const unlogged = unloggedByDay(s, month)
  return monthDays(month).map((date) => {
    const daySpent = spent.get(date) ?? 0
    const dayUnlogged = unlogged.get(date) ?? 0
    const tracked = start !== null && date >= start
    return { date, spent: daySpent, unlogged: dayUnlogged, tracked, noSpend: tracked && date <= today && daySpent === 0 && dayUnlogged === 0 }
  })
}

export interface NoSpendStreaks {
  /** The run ending on the last settled day of this month, or on today when the month is current. */
  current: number
  /** The longest run within this month. */
  longest: number
}

/** Runs of no-spend days within one month. A run that crosses a month boundary is split at the month. */
export function noSpendStreaks(days: CalendarDay[], today = localDate()): NoSpendStreaks {
  let current = 0
  let longest = 0
  for (const day of days) {
    if (day.date > today) break
    current = day.noSpend ? current + 1 : 0
    longest = Math.max(longest, current)
  }
  return { current, longest }
}
