import { expect, it } from 'vitest'
import { parseSms } from './parser'

const at = (date: string) => new Date(`${date}T10:00:00`).getTime()

it.each([
  ['Thank you for your payment of Rs 1200 towards bill. Next bill due on 5 Dec', 1200],
  ['Bill payment of Rs 1200 is successful. Bill due date was 15-12-2026', 1200],
  ['Auto debit of Rs 600 for Netflix successful. Next payment due on 7 Dec', 600],
  ['NACH debit of Rs 700 from a/c XX12 for SIP. Due date 10-11-2026', 700],
  ['Purchase of Rs 500 at SHOP on card XX1. Payment due on 15 Dec', 500],
  ['Rs 500 purchase on card XX12. Bill due on 15 Dec', 500],
] as const)('logs money that already moved as a transaction, not a bill: %s', (body, amount) => {
  expect(parseSms(body, at('2026-11-01'))).toMatchObject({ kind: 'transaction', type: 'out', amount })
})

it.each([
  ['Your credit card bill of Rs 5000 is due on 15 Dec', 5000],
  ['Credit card statement: Total Due Rs 5000, Min Due Rs 250. Due date 15-12-2026', 5000],
  ['Electricity bill Rs 1200 due by 15-12-2026. Pay now', 1200],
  ['Rs 1200 bill. Pay by 15-12-2026', 1200],
  ['Your mobile bill of Rs 499 is generated. Pay by 12 Dec to avoid late fee', 499],
  ['Reminder: EMI of Rs 5000 due on 5 Jan for loan a/c XX1234', 5000],
] as const)('keeps a bill that has not been paid: %s', (body, amount) => {
  expect(parseSms(body, at('2026-11-01'))).toMatchObject({ kind: 'bill', amount })
})

it.each([
  ['Your bill of Rs 500 is due on 12 Nov. Ignore if already paid.', 500],
  ['Your bill of Rs 500 is due on 12 Nov. Statement sent to your email.', 500],
  ['Statement sent to your email. Your bill of Rs 500 is due on 12 Nov.', 500],
  ['Credit card purchase statement. Total due Rs 500 by 15-12-2026.', 500],
  ['Credit card bill Rs 500 due on 12 Nov 2026. Payment received after due date will attract charges', 500],
  ['HDFC Card XX1234 statement generated on 01-11-2026. Total due Rs 5,000. Pay by 15-11-2026', 5000],
  ['Minimum Amount Due Rs 250. Total Amount Due Rs 5000. Due Date 15-12-2026', 5000],
  ['Total Amount Due: Rs 5,000. Minimum Amount Due: Rs 250. Pay by 15 Dec 2026', 5000],
  ['Total Amt Due Rs 5000, Min Amt Due Rs 250, due date 15-12-2026', 5000],
  ['Minimum Amount Due Rs 250. Bill Rs 5000 due on 15-12-2026', 5000],
  ['Statement generated on 01-11-2026. Total due Rs 500', 500],
  ['Payment due Rs 500 due on 29 Feb', 500],
  ['Total due Rs 500 due on 15-12-2026 card XX1234', 500],
  ['Payment due Rs 500 card XX1234', 500],
  ['Loan EMI of Rs 5000 due on 5 Jan', 5000],
  ['Get your loan EMI of Rs 5000 due on 5 Jan for a/c XX1234', 5000],
] as const)('keeps bill rows from the existing tables unchanged: %s', (body, amount) => {
  expect(parseSms(body, at('2026-11-01'))).toMatchObject({ kind: 'bill', amount })
})

it.each([
  ['Your debit card XX12 has been credited with Rs 300', 'in', 300],
  ['Rs 300 refund to your Debit Card XX12 has been credited', 'in', 300],
  ['Debit card XX12: refund of Rs 300 received', 'in', 300],
  ['Successfully credited Rs 300 to your a/c XX12', 'in', 300],
  ['Successfully received Rs 500 from ARUN', 'in', 500],
  ['Successful transfer: Rs 500 credited to a/c XX12', 'in', 500],
  ['Transaction successful. Rs 500 received from ARUN', 'in', 500],
  ['Refund of Rs 300 successful', 'in', 300],
  ['Your Debit Card XX12 was used for Rs 500 at SHOP', 'out', 500],
  ['Recharge of Rs 199 successful', 'out', 199],
  ['Auto debit of Rs 600 for Netflix successful. Next payment due on 7 Dec', 'out', 600],
  ['NACH debit of Rs 700 from a/c XX12 for SIP. Due date 10-11-2026', 'out', 700],
] as const)('keeps credits from reading as debits: %s', (body, type, amount) => {
  expect(parseSms(body, at('2026-11-01'))).toMatchObject({ kind: 'transaction', type, amount })
})
