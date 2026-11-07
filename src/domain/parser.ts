export type ParsedSms =
  | { kind: 'skipped'; reason: string }
  | {
      kind: 'transaction'
      amount: number
      type: 'in' | 'out'
      ref: string | null
      account: string | null
      payee: string
    }

const MAX_SMS_LENGTH = 2000
const skipped = (reason: string): ParsedSms => ({ kind: 'skipped', reason })

/** Prefer missing a withdrawal over silently treating another payment as cash. */
export function cashWithdrawal(input: string): boolean {
  const raw = input.slice(0, MAX_SMS_LENGTH)
  return /\batm\b|\bcash\s+(?:withdrawal|withdrawn)\b/i.test(raw) &&
    /\b(withdrawn|withdrawal|wdl)\b/i.test(raw) &&
    !/\b(reversed|reversal|reverted|refund(?:ed)?|credited|could not|not processed|unable|insufficient)\b/i.test(raw) &&
    !/\b(limit|use upi|offer)\b/i.test(raw) &&
    !/\b(upi|vpa|neft|imps|nach|emi|sip|mandate|wallet|pos|purchase|spent)\b/i.test(raw)
}

export function parseSms(input: string): ParsedSms {
  const raw = input.slice(0, MAX_SMS_LENGTH)
  if (/\botp\b|one.?time pass|verification code/i.test(raw)) return skipped('OTP, money has not moved')
  if (/\b(failed|declined|unsuccessful|could not|not processed)\b/i.test(raw)) return skipped('Failed payment')
  if (/will be debited|collect request|has requested|payment due|due on|pre-?approved|\boffer\b/i.test(raw)) {
    return skipped('Request, bill or promo. Money has not moved')
  }

  const amountText = raw.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1]
  const amount = amountText ? Number.parseFloat(amountText.replace(/,/g, '')) : 0
  if (!(amount > 0)) return skipped('No amount found')

  const creditAt = raw.search(/\b(credited|received|refund(ed)?|reversed|reversal|deposited)\b/i)
  let debitAt = raw.search(/\b(debited|sent|spent|paid|withdrawn|purchase)\b/i)
  if (debitAt < 0 && creditAt < 0 && cashWithdrawal(raw)) debitAt = 0
  if (creditAt < 0 && debitAt < 0) return skipped('No credit or debit wording')
  const atmReversal = /\b(reversed|reversal)\b/i.test(raw) && /\batm\b/i.test(raw) && /\b(withdrawn|withdrawal|wdl)\b/i.test(raw)
  const type = atmReversal ? 'in' : debitAt >= 0 && (creditAt < 0 || debitAt < creditAt) ? 'out' : 'in'

  return {
    kind: 'transaction',
    amount,
    type,
    ref: raw.match(/(?:ref(?:erence)?(?:\s*no\.?)?|rrn|txn(?:\s*id)?|upi)[:.\s#-]*(\d{6,})/i)?.[1] ?? null,
    account: raw.match(/(?:a\/c|acct|account|card)\s*(?:no\.?\s*)?[x*.]*(\d{3,4})/i)?.[1] ?? null,
    payee: readPayee(raw, type),
  }
}

function readPayee(raw: string, type: 'in' | 'out'): string {
  const lead = type === 'out' ? '(?:to|at)' : 'from'
  const pattern = new RegExp(
    `\\b${lead}\\s+(?:vpa\\s+)?([A-Za-z0-9@._& -]{2,40}?)(?=\\s+(?:on|ref|upi|via|not)\\b|[.,;]\\s|[.,;]?\\s*$)`,
    'gi',
  )
  for (const match of raw.matchAll(pattern)) {
    const name = match[1]
    if (name && !/^(a\/?c|acct|account|your)\b/i.test(name)) return name.trim()
  }
  return 'Unknown payee'
}

export function prettyPayee(payee: string): string {
  const name = payee.split('@')[0]?.replace(/[._]/g, ' ').replace(/\d+$/, '').trim() ?? ''
  if (!name) return payee
  return name.replace(/\w\S*/g, (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
}
