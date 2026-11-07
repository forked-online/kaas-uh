import { describe, expect, it } from 'vitest'
import { calendarDays, monthDays, noSpendStreaks, trackingStart } from './calendar'
import { addCashTxn, addManualTxn, emptyState, ingestInbox, linkRefund, logMessage, monthTotals } from './ledger'
import type { AppState } from './types'

const TODAY = '2026-11-07'
const day = (n: number) => `2026-11-${String(n).padStart(2, '0')}`
const at = (date: string) => new Date(`${date}T12:00:00`).getTime()
const sms = (id: string, body: string, date: string) => ({ id, address: 'VM-HDFCBK', body, date: at(date) })
const debit = (amount: string) => `Rs.${amount} debited from a/c XX4821 to invented.shop@okaxis. UPI Ref 631188200451.`
const spend = (s: AppState, date: string, amount: number, categoryId = 'food') =>
  addManualTxn(s, { type: 'out', amount, categoryId, payee: 'Invented shop', note: '', date })
const started = (s: AppState, date: string): AppState => ({ ...s, settings: { ...s.settings, smsStartMs: at(date) } })

describe('calendarDays', () => {
  it('splits a month into days whose totals add up to monthTotals', () => {
    let s = emptyState()
    s = spend(s, day(2), 5000)
    s = spend(s, day(2), 2000)
    s = spend(s, day(3), 7000, 'shop')
    s = spend(s, day(3), 9000, 'lent')
    s = addCashTxn(s, { amount: 1000, categoryId: 'food', payee: 'Invented tea stall', note: '', date: day(5), kind: 'spend' })
    s = ingestInbox(s, [sms('w1', 'Rs 3000 withdrawn from a/c XX1234 at ATM INVENTED', day(4))], at(day(4))).state
    s = logMessage(s, s.messages[0]!.id, { kind: 'cash', note: '' })
    s = spend(s, day(6), 4000, 'shop')
    s = addManualTxn(s, { type: 'in', amount: 4000, categoryId: 'refund', payee: 'Invented shop', note: '', date: day(7) })
    s = linkRefund(s, s.txns.at(-1)!.id, s.txns.at(-2)!.id)

    const days = calendarDays(s, '2026-11', TODAY)
    expect(days).toHaveLength(30)
    expect(days.find((d) => d.date === day(2))?.spent).toBe(7000)
    expect(days.find((d) => d.date === day(3))?.spent).toBe(7000)
    expect(days.find((d) => d.date === day(4))?.spent).toBe(0)
    expect(days.find((d) => d.date === day(5))?.spent).toBe(1000)
    expect(days.find((d) => d.date === day(6))?.spent).toBe(0)
    expect(days.find((d) => d.date === day(7))?.spent).toBe(0)
    expect(days.reduce((sum, d) => sum + d.spent, 0)).toBe(monthTotals(s, '2026-11').spent)
  })

  it('marks a day with an unlogged payment and keeps it out of a no-spend streak', () => {
    let s = started(emptyState(), day(1))
    s = spend(s, day(2), 5000)
    s = ingestInbox(s, [sms('u1', debit('30.00'), day(4))], at(day(4))).state

    const days = calendarDays(s, '2026-11', TODAY)
    expect(days.find((d) => d.date === day(4))).toMatchObject({ spent: 0, unlogged: 3000, tracked: true, noSpend: false })
    expect(noSpendStreaks(days, TODAY)).toEqual({ current: 3, longest: 3 })
  })

  it('never counts days before tracking began', () => {
    const s = spend(emptyState(), day(5), 5000)
    const days = calendarDays(s, '2026-11', TODAY)
    expect(days.filter((d) => d.date < day(5)).every((d) => !d.tracked && !d.noSpend)).toBe(true)
    expect(days.find((d) => d.date === day(5))?.tracked).toBe(true)
    expect(trackingStart(s)).toBe(day(5))
    expect(noSpendStreaks(days, TODAY)).toEqual({ current: 2, longest: 2 })
  })

  it('starts tracking at the saved SMS start point', () => {
    let s = started(emptyState(), day(1))
    s = spend(s, day(3), 5000)
    const days = calendarDays(s, '2026-11', TODAY)
    expect(days.find((d) => d.date === day(1))?.tracked).toBe(true)
    expect(noSpendStreaks(days, TODAY)).toEqual({ current: 4, longest: 4 })
  })

  it('does not count future days as no-spend yet', () => {
    const s = started(emptyState(), day(1))
    const days = calendarDays(s, '2026-11', TODAY)
    expect(days.filter((d) => d.date > TODAY).every((d) => !d.noSpend)).toBe(true)
    expect(noSpendStreaks(days, TODAY)).toEqual({ current: 7, longest: 7 })
  })

  it('keeps a pending cash withdrawal out of the streak block', () => {
    let s = started(emptyState(), day(1))
    s = ingestInbox(s, [sms('c1', 'Rs 2000 withdrawn from a/c XX1234 at ATM INVENTED', day(3))], at(day(3))).state
    const days = calendarDays(s, '2026-11', TODAY)
    expect(days.find((d) => d.date === day(3))).toMatchObject({ unlogged: 0, noSpend: true })
  })

  it('rejects an impossible month without allocating a grid', () => {
    expect(monthDays('2026-13')).toEqual([])
    expect(monthDays('nope')).toEqual([])
    expect(calendarDays(emptyState(), '2026-00', TODAY)).toEqual([])
  })
})
