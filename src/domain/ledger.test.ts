import { describe, expect, it } from 'vitest'
import { addCycle, addDays, diffDays } from './dates'
import {
  addCategory, addDebt, addManualTxn, addSubscription, debtLeft, deleteDebt, deleteTxn, emptyState, ignoreMessage,
  ingestInbox, logBatch, logMessage, markAsked, monthTotals, pendingMessages, recordRepayment, restoreMessage,
  subscriptionStatus, suggestDecision, FIRST_SCAN_DAYS, nextScanSince, scanSince,
} from './ledger'
import type { AppState } from './types'

const NOW = new Date('2026-11-07T09:00:00').getTime()
const TODAY = '2026-11-07'
const sms = (nativeId: string, body: string, address = 'VM-HDFCBK', date = NOW) => ({ id: nativeId, address, body, date })
const tea = 'Rs.50.00 debited from a/c XX4821 to raju.teastall@okaxis on 07-11-26. UPI Ref 631188200451.'
const ingest = (s: AppState, ...m: ReturnType<typeof sms>[]) => ingestInbox(s, m, NOW).state
const only = (s: AppState) => {
  const m = pendingMessages(s)[0]
  if (!m) throw new Error('no pending message')
  return m
}

describe('ingestInbox', () => {
  it('queues a debit in paise', () => {
    const s = ingest(emptyState(), sms('1', tea))
    expect(only(s)).toMatchObject({ status: 'pending', amount: 5000, type: 'out', ref: '631188200451' })
  })

  it('does not requeue a message seen before, even after it was logged', () => {
    let s = ingest(emptyState(), sms('1', tea))
    s = logMessage(s, only(s).id, { kind: 'expense', categoryId: 'food', note: '', remember: false })
    s = ingest(s, sms('1', tea))
    expect(pendingMessages(s)).toHaveLength(0)
    expect(s.messages).toHaveLength(1)
  })

  it('marks a second message with the same UPI ref as duplicate', () => {
    const s = ingest(emptyState(), sms('1', tea), sms('2', 'Sent Rs.50 to raju.teastall@okaxis. UPI Ref No 631188200451.', 'PAYAPP'))
    expect(pendingMessages(s)).toHaveLength(1)
    expect(s.messages.filter((m) => m.status === 'duplicate')).toHaveLength(1)
  })

  it('marks same amount within two minutes and no ref as duplicate, but not later ones', () => {
    const body = 'Rs 100 debited from a/c 1234'
    const s = ingest(emptyState(), sms('1', body), sms('2', body, 'X', NOW + 60_000), sms('3', body, 'X', NOW + 600_000))
    expect(pendingMessages(s)).toHaveLength(2)
  })

  it('never stores skipped messages such as OTPs', () => {
    const r = ingestInbox(emptyState(), [sms('1', '123456 is your OTP for a payment of Rs.2,000.')], NOW)
    expect(r.state.messages).toHaveLength(0)
    expect(r.skipped).toBe(1)
  })

  it('ignores messages from personal phone numbers', () => {
    const r = ingestInbox(emptyState(), [sms('1', 'I paid Rs 500 to him', '+919876543210')], NOW)
    expect(r.state.messages).toHaveLength(0)
  })

  it('moves the scan mark forward and scans with an overlap', () => {
    const s = ingest(emptyState(), sms('1', tea))
    expect(s.settings.lastScanMs).toBe(NOW)
    expect(scanSince(s, NOW)).toBe(NOW - 3 * 86_400_000)
    expect(scanSince(emptyState(), NOW)).toBe(NOW - FIRST_SCAN_DAYS * 86_400_000)
  })
})

describe('amount guards', () => {
  it.each([0, -5, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])('rejects %s', (amount) => {
    const base = { categoryId: 'food', payee: 'a', note: '', date: TODAY, type: 'out' as const }
    expect(() => addManualTxn(emptyState(), { ...base, amount })).toThrow('valid amount')
    expect(() => addDebt(emptyState(), { person: 'A', amount, note: '', date: TODAY, askOn: TODAY })).toThrow('valid amount')
    expect(() => addSubscription(emptyState(), { name: 'x', amount, cycle: 'Monthly', next: TODAY, categoryId: 'subs', match: 'x' })).toThrow('valid amount')
    const s = addDebt(emptyState(), { person: 'A', amount: 100, note: '', date: TODAY, askOn: TODAY })
    expect(() => recordRepayment(s, s.debts[0]!.id, amount, TODAY)).toThrow('valid amount')
  })

  it('skips an absurdly large SMS amount', () => {
    expect(ingestInbox(emptyState(), [sms('1', 'Rs 99999999999999999999 debited from a/c 1234')], NOW).state.messages).toHaveLength(0)
  })

  it('reads a delayed message that arrives inside the overlap', () => {
    const first = ingest(emptyState(), sms('1', tea))
    const late = sms('2', 'Rs 10 debited from a/c 1234 to a@b. Ref 7777777', 'X', NOW - 2 * 86_400_000)
    expect(late.date).toBeGreaterThan(scanSince(first, NOW))
    expect(pendingMessages(ingest(first, late))).toHaveLength(2)
  })
})

describe('payee rules', () => {
  const phone = 'Rs.20 debited from a/c XX4821 to 9876543210@ybl. UPI Ref 1111111'
  it('never saves a rule that would match every payee', () => {
    let s = ingest(emptyState(), sms('1', phone))
    s = logMessage(s, only(s).id, { kind: 'expense', categoryId: 'food', note: '', remember: true })
    expect(Object.keys(s.rules)).toEqual([])
    s = ingest(s, sms('2', tea))
    expect(suggestDecision(s, only(s))).toMatchObject({ categoryId: null, fromRule: false })
  })

  it('shows the raw payee when the name would be empty', () => {
    const s = ingest(emptyState(), sms('1', phone))
    const out = logMessage(s, only(s).id, { kind: 'expense', categoryId: 'food', note: '', remember: false })
    expect(out.txns[0]!.payee).toBe('9876543210@ybl')
  })

  it('ignores a rule whose category no longer exists', () => {
    const s = { ...ingest(emptyState(), sms('1', tea)), rules: { rajuteastall: 'gone' } }
    expect(suggestDecision(s, only(s))).toMatchObject({ categoryId: null, fromRule: false })
  })
})

describe('logMessage', () => {
  it('logs an expense and remembers the payee', () => {
    let s = ingest(emptyState(), sms('1', tea))
    s = logMessage(s, only(s).id, { kind: 'expense', categoryId: 'food', note: 'tea', remember: true })
    expect(s.txns[0]).toMatchObject({ amount: 5000, categoryId: 'food', payee: 'Raju Teastall', source: 'sms', date: TODAY })
    s = ingest(s, sms('2', 'Rs.20 debited from a/c XX4821 to raju.teastall@okaxis. UPI Ref 999999999'))
    expect(suggestDecision(s, only(s))).toMatchObject({ kind: 'expense', categoryId: 'food', fromRule: true })
  })

  it('throws when logging a message that is not pending', () => {
    let s = ingest(emptyState(), sms('1', tea))
    const id = only(s).id
    s = ignoreMessage(s, id)
    expect(() => logMessage(s, id, { kind: 'expense', categoryId: 'food', note: '', remember: false })).toThrow()
    expect(pendingMessages(restoreMessage(s, id))).toHaveLength(1)
  })

  it('creates a debt when money was lent, excluded from spending', () => {
    let s = ingest(emptyState(), sms('1', tea))
    s = logMessage(s, only(s).id, { kind: 'lent', debtId: null, person: 'Raju', askOn: '2026-11-21', note: '' })
    expect(s.debts[0]).toMatchObject({ person: 'Raju', nextAsk: '2026-11-21' })
    expect(debtLeft(s.debts[0]!)).toBe(5000)
    expect(monthTotals(s, '2026-11').spent).toBe(0)
  })

  it('applies a repayment and sends any excess to income', () => {
    let s = addDebt(emptyState(), { person: 'Arun Kumar', amount: 80000, note: '', date: TODAY, askOn: TODAY })
    const d = s.debts[0]!
    expect(suggestDecision(ingest(s, sms('1', 'INR 1,000.00 credited to A/c XX4821 from ARUN KUMAR on 07-11-26.')), only(ingest(s, sms('1', 'INR 1,000.00 credited to A/c XX4821 from ARUN KUMAR on 07-11-26.')))).kind).toBe('repaid')
    s = ingest(s, sms('1', 'INR 1,000.00 credited to A/c XX4821 from ARUN KUMAR on 07-11-26.'))
    s = logMessage(s, only(s).id, { kind: 'repaid', debtId: d.id, note: '' })
    expect(debtLeft(s.debts[0]!)).toBe(0)
    expect(monthTotals(s, '2026-11').income).toBe(20000)
  })

  it('links a subscription, advances it and updates a changed price', () => {
    let s = addSubscription(emptyState(), { name: 'Netflix', amount: 49900, cycle: 'Monthly', next: TODAY, categoryId: 'subs', match: 'netflix' })
    s = ingest(s, sms('1', 'Rs 649 spent on card XX9012 at NETFLIX on 07-Nov. Ref 912233445566.'))
    const suggestion = suggestDecision(s, only(s))
    expect(suggestion.kind).toBe('subscription')
    s = logMessage(s, only(s).id, { kind: 'subscription', subscriptionId: s.subs[0]!.id, note: '' })
    expect(s.subs[0]).toMatchObject({ amount: 64900, next: '2026-12-07' })
  })

  it('logs a batch', () => {
    let s = ingest(emptyState(), sms('1', tea), sms('2', 'Rs 30 debited from a/c 1234 to a@b. Ref 1234567'))
    s = logBatch(s, pendingMessages(s).map((m) => m.id), 'food', 'small')
    expect(s.txns).toHaveLength(2)
    expect(pendingMessages(s)).toHaveLength(0)
  })
})

describe('deleteTxn undoes its effects', () => {
  it('returns the message to review and reverses a debt link', () => {
    let s = ingest(emptyState(), sms('1', tea))
    s = logMessage(s, only(s).id, { kind: 'lent', debtId: null, person: 'Raju', askOn: TODAY, note: '' })
    s = deleteTxn(s, s.txns[0]!.id)
    expect(pendingMessages(s)).toHaveLength(1)
    expect(s.debts).toHaveLength(0)
  })

  it('reverses a repayment and a subscription advance', () => {
    let s = addDebt(emptyState(), { person: 'A', amount: 1000, note: '', date: TODAY, askOn: TODAY })
    s = recordRepayment(s, s.debts[0]!.id, 400, TODAY)
    const repay = s.txns.find((t) => t.categoryId === 'repay')!
    s = deleteTxn(s, repay.id)
    expect(debtLeft(s.debts[0]!)).toBe(1000)

    s = addSubscription(s, { name: 'Netflix', amount: 100, cycle: 'Monthly', next: TODAY, categoryId: 'subs', match: 'netflix' })
    s = ingest(s, sms('9', 'Rs 1 spent on card XX9012 at NETFLIX. Ref 912233445566.'))
    s = logMessage(s, only(s).id, { kind: 'subscription', subscriptionId: s.subs[0]!.id, note: '' })
    s = deleteTxn(s, s.txns.find((t) => t.subscriptionId)!.id)
    expect(s.subs[0]!.next).toBe(TODAY)
  })

  it('deleteDebt removes linked entries and requeues messages', () => {
    let s = ingest(emptyState(), sms('1', tea))
    s = logMessage(s, only(s).id, { kind: 'lent', debtId: null, person: 'Raju', askOn: TODAY, note: '' })
    s = deleteDebt(s, s.debts[0]!.id)
    expect(s.txns).toHaveLength(0)
    expect(pendingMessages(s)).toHaveLength(1)
  })
})

describe('debts and subscriptions', () => {
  it('rejects a repayment larger than what is owed', () => {
    const s = addDebt(emptyState(), { person: 'A', amount: 1000, note: '', date: TODAY, askOn: TODAY })
    expect(() => recordRepayment(s, s.debts[0]!.id, 1001, TODAY)).toThrow()
  })

  it('records asking and the next reminder', () => {
    let s = addDebt(emptyState(), { person: 'A', amount: 1000, note: '', date: TODAY, askOn: TODAY })
    s = markAsked(s, s.debts[0]!.id, '2026-11-10', TODAY)
    expect(s.debts[0]).toMatchObject({ nextAsk: '2026-11-10' })
    expect(s.debts[0]!.events.at(-1)).toMatchObject({ kind: 'asked', date: TODAY })
  })

  it('reports a late subscription', () => {
    const s = addSubscription(emptyState(), { name: 'Gym', amount: 1, cycle: 'Monthly', next: '2026-11-03', categoryId: 'subs', match: 'gym' })
    expect(subscriptionStatus(s.subs[0]!, TODAY)).toBe('late')
  })

  it('keeps totals exact in paise', () => {
    let s = addManualTxn(emptyState(), { type: 'out', amount: 10, categoryId: 'food', payee: 'a', note: '', date: TODAY })
    s = addManualTxn(s, { type: 'out', amount: 20, categoryId: 'food', payee: 'b', note: '', date: TODAY })
    expect(monthTotals(s, '2026-11').spent).toBe(30)
  })

  it('adds a custom category and rejects a blank name', () => {
    const before = emptyState().categories.length
    expect(addCategory(emptyState(), 'Pets', 'out').categories).toHaveLength(before + 1)
    expect(() => addCategory(emptyState(), '  ', 'out')).toThrow()
  })
})

describe('dates', () => {
  it('keeps the billing day across short months', () => {
    expect(addCycle('2027-01-31', 'Monthly', 31)).toBe('2027-02-28')
    expect(addCycle('2027-02-28', 'Monthly', 31)).toBe('2027-03-31')
    expect(addCycle('2028-02-29', 'Yearly', 29)).toBe('2029-02-28')
  })

  it('does date arithmetic across daylight changes and months', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(diffDays('2026-11-10', '2026-11-07')).toBe(3)
  })
})

describe('nextScanSince', () => {
  it('backs up one millisecond to catch ties', () => {
    expect(nextScanSince(100, 500)).toBe(499)
  })
  it('always moves forward, even when a whole page shares one timestamp', () => {
    expect(nextScanSince(499, 500)).toBe(500)
  })
})
