import { expect, it } from 'vitest'
import { parseSms } from './parser'
import { emptyState, ingestInbox } from './ledger'

it.each([
  ['Rs 5000 debited from a/c XX1234 towards loan EMI. Ref 123456789', 'out', 5000],
  ['Cashback of Rs 50 credited to your a/c XX1234', 'in', 50],
  ['Rs 1000 credited to a/c XX1234 as loan disbursal', 'in', 1000],
  ['Rs 300 paid to WIN STORES via UPI ref 123456789', 'out', 300],
  ['Rs 200 spent on card XX1234 at CASHBACK MART', 'out', 200],
  ['Rs 2500 paid towards your loan, next due on 5 Jan', 'out', 2500],
] as const)('retains completed money movement: %s', (body, type, amount) => {
  expect(parseSms(body)).toMatchObject({ kind: 'transaction', type, amount })
  const { state } = ingestInbox(emptyState(), [{ id: '1', address: 'VM-FAKEBK', body, date: 1760000000000 }], 1760000000000)
  expect(state.messages).toMatchObject([{ type, amount: amount * 100 }])
})

it.each([
  'Pay bill of Rs 500 on 15 Dec & get 10% cashback',
  'Get Rs 500000 loan, choose EMI due date of your choice',
  'Pre-approved loan, EMI due date of your choice',
])('does not add a promotional bill: %s', (body) => {
  expect(parseSms(body)).toMatchObject({ kind: 'skipped' })
})

it('recognises a loan EMI due without promotional wording as a bill', () => {
  expect(parseSms('Loan EMI of Rs 5000 due on 5 Jan')).toMatchObject({ kind: 'bill', amount: 5000 })
  expect(parseSms('Get your loan EMI of Rs 5000 due on 5 Jan for a/c XX1234')).toMatchObject({ kind: 'bill', amount: 5000 })
})

it.each([
  ['Rs.50.00 debited from a/c XX4821 to raju.teastall@okaxis on 07-11-26. UPI Ref 631188200451.', 'out', 50],
  ['INR 1,000.00 credited to A/c XX4821 from ARUN KUMAR on 07-11-26.', 'in', 1000],
  ['Rs 649 spent on card XX9012 at NETFLIX on 07-Nov. Ref 912233445566.', 'out', 649],
  ['Rs.20 debited from a/c 1234 and credited to a@b.', 'out', 20],
  ['Rs 10 debited from a/c 1234', 'out', 10],
  ['Rs 10 debited to ' + 'a '.repeat(200_000), 'out', 10],
  ['Sent Rs.50 to raju.teastall@okaxis. UPI Ref No 631188200451.', 'out', 50],
  ['Rs 100 debited from a/c 1234', 'out', 100],
  ['I paid Rs 500 to him', 'out', 500],
  ['Rs 10 debited from a/c 1234 to a@b. Ref 7777777', 'out', 10],
  ['Rs.20 debited from a/c XX4821 to 9876543210@ybl. UPI Ref 1111111', 'out', 20],
  ['Rs.20 debited from a/c XX4821 to raju.teastall@okaxis. UPI Ref 999999999', 'out', 20],
  ['Rs 30 debited from a/c 1234 to a@b. Ref 1234567', 'out', 30],
  ['Rs 1 spent on card XX9012 at NETFLIX. Ref 912233445566.', 'out', 1],
] as const)('preserves parser and ledger transaction fixture: %s', (body, type, amount) => {
  expect(parseSms(body)).toMatchObject({ kind: 'transaction', type, amount })
  const { state } = ingestInbox(emptyState(), [{ id: '1', address: 'VM-FAKEBK', body, date: 1760000000000 }], 1760000000000)
  expect(state.messages).toMatchObject([{ type, amount: amount * 100 }])
})
