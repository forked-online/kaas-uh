import { describe, expect, it } from 'vitest'
import { emptyState, ingestInbox, suggestDecision } from './ledger'
import { cashWithdrawal, parseSms } from './parser'

describe('cash withdrawal recognition', () => {
  it.each([
    'Rs 500 withdrawn from a/c XX1234 to merchant@upi',
    'Rs 500 withdrawn via UPI to SHOP',
    'Rs 500 withdrawn from a/c XX1234 for EMI of loan',
    'Rs 500 withdrawn from a/c XX1234 towards SIP mutual fund',
    'Rs 500 withdrawn from a/c XX1234 via NACH mandate',
    'Rs 500 withdrawn from a/c XX1234 by Zerodha',
    'Rs 500 withdrawn from Paytm wallet to bank a/c XX1234',
    'Rs 500 withdrawn from a/c online POS purchase at AMAZON',
    'Rs 1000 withdrawn at ATM has been reversed to a/c XX1234',
    'Reversal: Rs 1000 withdrawn at ATM has been credited back to a/c XX1234',
    'Cash withdrawal of Rs 1000 from a/c XX1234 could not be processed',
    'Rs 450 spent on card XX1234 at INVENTEDSHOP. Daily ATM withdrawal limit Rs 40000.',
    'Rs 450 paid to invented@upi. Ref 123456789012. For cash withdrawal at shops use UPI.',
    'Withdrawal of Rs 300 from PF account credited to your bank',
    'Your withdrawal request of Rs 500 is received',
  ])('does not recognise unrelated or failed text: %s', (body) => {
    expect(cashWithdrawal(body)).toBe(false)
  })

  it.each(['reverted', 'refund', 'refunded', 'not processed', 'unable', 'insufficient', 'limit', 'use UPI', 'offer', 'VPA', 'NEFT', 'IMPS', 'mandate', 'wallet', 'POS', 'purchase', 'spent'])('rejects an ATM text containing %s', (word) => {
    expect(cashWithdrawal(`Rs 500 withdrawn at ATM ${word}`)).toBe(false)
  })

  it.each([
    'Rs 2000 withdrawn from a/c XX1234 at ATM INVENTED',
    'ATM withdrawal of Rs 1000 from a/c XX1234',
    'Rs 500 debited for ATM withdrawal from a/c XX1234',
    'Rs 500 debited from a/c XX1234 ATM WDL ref 123456',
    'Your a/c XX1234 is debited with Rs 3000 for Cash Withdrawal at ATM',
    'Rs 500 CASH WITHDRAWN AT ATM',
  ])('recognises invented ATM wording: %s', (body) => {
    expect(cashWithdrawal(body)).toBe(true)
  })

  it('never suggests cash on a message marked in', () => {
    const body = 'Rs 2000 withdrawn from a/c XX1234 at ATM INVENTED'
    const s = ingestInbox(emptyState(), [{ id: '1', address: 'XX-FAKEBK', body, date: 1 }], 2).state
    expect(suggestDecision(s, { ...s.messages[0]!, type: 'in' }).kind).not.toBe('cash')
  })

  it.each([
    'Rs 1000 withdrawn at ATM has been reversed to a/c XX1234',
    'Reversal: Rs 1000 withdrawn at ATM has been credited back to a/c XX1234',
  ])('classifies a reversal as in: %s', (body) => {
    expect(parseSms(body)).toMatchObject({ kind: 'transaction', type: 'in' })
  })

  it('skips a failed withdrawal', () => {
    expect(parseSms('Cash withdrawal of Rs 1000 from a/c XX1234 could not be processed')).toMatchObject({ kind: 'skipped' })
  })

  it('keeps an ordinary payment with an unrelated reversal notice as out', () => {
    expect(parseSms('Rs 450 paid to SHOP. Previous reversal is complete.')).toMatchObject({ kind: 'transaction', type: 'out' })
  })

  it.each([
    'ATM WDL Rs 500 a/c XX1234',
    'Withdrawal of Rs 500 from ATM using card XX1234',
  ])('parses ATM withdrawal without another debit word: %s', (body) => {
    expect(parseSms(body)).toMatchObject({ kind: 'transaction', type: 'out' })
  })
})
