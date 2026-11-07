import { expect, it } from 'vitest'
import { parseSms } from './parser'
import { answerBillSender, billCandidates, billPaymentCandidates } from './bills'
import { addManualTxn, addSubscription, emptyState, ingestInbox } from './ledger'
import { plannedReminders } from './reminders'

const at = (date: string) => new Date(`${date}T10:00:00`).getTime()

it.each([
  ['Rs.50.00 debited from a/c XX4821 to raju.teastall@okaxis on 07-11-26. UPI Ref 631188200451.', { kind: 'transaction', amount: 50, type: 'out', ref: '631188200451', account: '4821', payee: 'raju.teastall@okaxis' }],
  ['INR 1,000.00 credited to A/c XX4821 from ARUN KUMAR on 07-11-26.', { kind: 'transaction', amount: 1000, type: 'in', ref: null, account: '4821', payee: 'ARUN KUMAR' }],
  ['Rs 649 spent on card XX9012 at NETFLIX on 07-Nov. Ref 912233445566.', { kind: 'transaction', type: 'out', amount: 649, account: '9012', payee: 'NETFLIX', ref: '912233445566' }],
  ['Rs.20 debited from a/c 1234 and credited to a@b.', { kind: 'transaction', type: 'out', amount: 20 }],
  ['123456 is your OTP for a payment of Rs.2,000.', { kind: 'skipped', reason: 'OTP, money has not moved' }],
  ['Your UPI payment of Rs.300 to swiggy@axis has failed.', { kind: 'skipped', reason: 'Failed payment' }],
  ['Hello, your parcel has arrived', { kind: 'skipped', reason: 'No amount found' }],
  ['Your balance is Rs 500', { kind: 'skipped', reason: 'No credit or debit wording' }],
  ['Rs 0 debited from a/c 1234', { kind: 'skipped', reason: 'No amount found' }],
  ['Rs 10 debited from a/c 1234', { kind: 'transaction', payee: 'Unknown payee' }],
  ['Rs 10 debited to ' + 'a '.repeat(200_000), { kind: 'transaction' }],
])('preserves existing parser behavior for %s', (text, expected) => {
  expect(parseSms(text)).toMatchObject(expected)
})

it.each([
  ['Your bill of Rs 500 is due on 12 Nov. Ignore if already paid.', { kind: 'bill', amount: 500 }],
  ['Your bill of Rs 500 is due on 12 Nov. Statement sent to your email.', { kind: 'bill', amount: 500 }],
  ['Statement sent to your email. Your bill of Rs 500 is due on 12 Nov.', { kind: 'bill', amount: 500 }],
  ['Credit card purchase statement. Total due Rs 500 by 15-12-2026.', { kind: 'bill', amount: 500 }],
  ['Credit card bill Rs 500 due on 12 Nov 2026. Payment received after due date will attract charges', { kind: 'bill', amount: 500 }],
  ['HDFC Card XX1234 statement generated on 01-11-2026. Total due Rs 5,000. Pay by 15-11-2026', { kind: 'bill', amount: 5000, dueDate: '2026-11-15' }],
  ['Minimum Amount Due Rs 250. Total Amount Due Rs 5000. Due Date 15-12-2026', { kind: 'bill', amount: 5000, dueDate: '2026-12-15' }],
  ['Total Amount Due: Rs 5,000. Minimum Amount Due: Rs 250. Pay by 15 Dec 2026', { kind: 'bill', amount: 5000, dueDate: '2026-12-15' }],
  ['Total Amt Due Rs 5000, Min Amt Due Rs 250, due date 15-12-2026', { kind: 'bill', amount: 5000 }],
  ['Rs 5000 paid. Next due on 15-12-2026', { kind: 'transaction', type: 'out' }],
  ['Rs. 5000 paid. Next due on 15-12-2026', { kind: 'transaction', type: 'out' }],
  ['Payment of Rs 5000 received for your card, total due Rs 0', { kind: 'transaction', type: 'in' }],
  ['Rs 200 debited for EMI due on 5 Jan', { kind: 'transaction', type: 'out' }],
  ['Pay bill of Rs 500 on 15 Dec & get 10% cashback', { kind: 'skipped' }],
  ['Get Rs 500000 loan, choose EMI due date of your choice', { kind: 'skipped' }],
  ['Pre-approved loan, EMI due date of your choice', { kind: 'skipped' }],
])('recognises invented wording: %s', (text, expected) => {
  expect(parseSms(text, at('2026-11-01'))).toMatchObject(expected)
})

it('uses the largest amount when a minimum is the only labelled amount', () => {
  expect(parseSms('Minimum Amount Due Rs 250. Bill Rs 5000 due on 15-12-2026')).toMatchObject({ kind: 'bill', amount: 5000 })
})

it('does not use a generation date as a missing due date', () => {
  expect(parseSms('Statement generated on 01-11-2026. Total due Rs 500')).toMatchObject({ kind: 'bill', dueDate: null })
})

it('resolves the next valid leap day for yearless dates', () => {
  expect(parseSms('Payment due Rs 500 due on 29 Feb', at('2026-12-01'))).toMatchObject({ kind: 'bill', dueDate: '2028-02-29' })
})

it('limits account matches to the due window for both review and logged payments', () => {
  const now = at('2026-12-01')
  let s = ingestInbox(emptyState(), [{ id: 'bill', address: 'VM-FAKEBK', body: 'Total due Rs 500 due on 15-12-2026 card XX1234', date: now }], now).state
  s = answerBillSender(s, 'FAKEBK', true, now)
  const message = { id: 'm', nativeId: 'n', from: 'VM-FAKEBK', body: '', receivedAt: at('2026-12-07'), status: 'pending' as const, amount: 1, type: 'out' as const, ref: null, account: '1234', payee: 'Invented' }
  expect(billCandidates(s, message)).toHaveLength(0)
  expect(billCandidates(s, { ...message, receivedAt: at('2026-12-08') })).toHaveLength(1)
  const txn = { id: 't', type: 'out' as const, amount: 1, categoryId: 'bill', payee: 'Invented', note: '', date: '2026-12-23', source: 'sms' as const, messageId: 'm' }
  s = { ...s, messages: [message], txns: [txn] }
  expect(billPaymentCandidates(s, s.bills[0]!)).toHaveLength(0)
  expect(billPaymentCandidates({ ...s, txns: [{ ...txn, date: '2026-12-22' }] }, s.bills[0]!)).toHaveLength(1)
})

it('limits undated account or amount matches to 45 days after receipt', () => {
  const now = at('2026-12-01')
  let s = ingestInbox(emptyState(), [{ id: 'bill', address: 'VM-FAKEBK', body: 'Payment due Rs 500 card XX1234', date: now }], now).state
  s = answerBillSender(s, 'FAKEBK', true, now)
  const message = { id: 'm', nativeId: 'n', from: 'VM-FAKEBK', body: '', receivedAt: at('2026-11-30'), status: 'pending' as const, amount: 1, type: 'out' as const, ref: null, account: '1234', payee: 'Invented' }
  expect(billCandidates(s, message)).toHaveLength(0)
  expect(billCandidates(s, { ...message, receivedAt: at('2027-01-15') })).toHaveLength(1)
  expect(billCandidates(s, { ...message, receivedAt: at('2027-01-16') })).toHaveLength(0)
  s = addManualTxn(s, { type: 'out', amount: 50000, categoryId: 'bill', payee: 'Invented', note: '', date: '2027-01-15' })
  expect(billPaymentCandidates(s, s.bills[0]!)).toHaveLength(1)
})

it('stops reminding for bills more than seven days overdue', () => {
  const now = at('2026-12-01')
  let s = ingestInbox(emptyState(), [{ id: 'bill', address: 'VM-FAKEBK', body: 'Total due Rs 500 due on 15-12-2026 card XX1234', date: now }], now).state
  s = answerBillSender(s, 'FAKEBK', true, now)
  expect(plannedReminders(s, at('2026-12-22')).filter((r) => r.route === 'bills')).toHaveLength(1)
  expect(plannedReminders(s, at('2026-12-23')).filter((r) => r.route === 'bills')).toHaveLength(0)
})

it('keeps existing subscription reminders ahead of bills under the cap', () => {
  const now = at('2026-12-01')
  let s = ingestInbox(emptyState(), [{ id: 'bill', address: 'VM-FAKEBK', body: 'Total due Rs 500 due on 15-12-2026', date: now }], now).state
  s = answerBillSender(s, 'FAKEBK', true, now)
  for (let i = 0; i < 50; i++) s = addSubscription(s, { name: `Invented ${i}`, amount: 1, cycle: 'Monthly', next: '2027-01-01', categoryId: 'subs', match: '' })
  const reminders = plannedReminders(s, now)
  expect(reminders).toHaveLength(50)
  expect(reminders.every((r) => r.route === 'subs')).toBe(true)
})
