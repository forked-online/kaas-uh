import { describe, expect, it } from 'vitest'
import { parseSms, prettyPayee } from './parser'

describe('parseSms', () => {
  it('reads a UPI debit', () => {
    expect(parseSms('Rs.50.00 debited from a/c XX4821 to raju.teastall@okaxis on 07-11-26. UPI Ref 631188200451.')).toEqual({
      kind: 'transaction', amount: 50, type: 'out', ref: '631188200451', account: '4821', payee: 'raju.teastall@okaxis',
    })
  })

  it('reads a credit and its sender', () => {
    expect(parseSms('INR 1,000.00 credited to A/c XX4821 from ARUN KUMAR on 07-11-26.')).toEqual({
      kind: 'transaction', amount: 1000, type: 'in', ref: null, account: '4821', payee: 'ARUN KUMAR',
    })
  })

  it('reads a card spend', () => {
    expect(parseSms('Rs 649 spent on card XX9012 at NETFLIX on 07-Nov. Ref 912233445566.')).toMatchObject({
      type: 'out', amount: 649, account: '9012', payee: 'NETFLIX', ref: '912233445566',
    })
  })

  it('uses the first direction word when a message has both', () => {
    expect(parseSms('Rs.20 debited from a/c 1234 and credited to a@b.')).toMatchObject({ type: 'out', amount: 20 })
  })

  it.each([
    ['123456 is your OTP for a payment of Rs.2,000.', 'OTP'],
    ['Your UPI payment of Rs.300 to swiggy@axis has failed.', 'Failed'],
    ['Hello, your parcel has arrived', 'No amount'],
    ['Your balance is Rs 500', 'No credit or debit'],
    ['Rs 0 debited from a/c 1234', 'No amount'],
  ])('skips %s', (raw, reason) => {
    const parsed = parseSms(raw)
    expect(parsed.kind).toBe('skipped')
    if (parsed.kind === 'skipped') expect(parsed.reason).toContain(reason)
  })

  it('recognises a bill with a yearless due date relative to the received date', () => {
    expect(parseSms('Your bill of Rs 500 is due on 12 Nov', new Date('2026-11-07T09:00:00').getTime())).toMatchObject({ kind: 'bill', amount: 500, dueDate: '2026-11-12' })
  })

  it('falls back when no payee can be read', () => {
    expect(parseSms('Rs 10 debited from a/c 1234')).toMatchObject({ payee: 'Unknown payee' })
  })

  it('handles very long hostile input quickly', () => {
    const started = performance.now()
    parseSms('Rs 10 debited to ' + 'a '.repeat(200_000))
    expect(performance.now() - started).toBeLessThan(500)
  })
})

describe('prettyPayee', () => {
  it('turns a UPI address into a name', () => {
    expect(prettyPayee('raju.teastall@okaxis')).toBe('Raju Teastall')
  })
})
