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

export function parseSms(input: string): ParsedSms {
  const raw = input.slice(0, MAX_SMS_LENGTH)
  if (/\botp\b|one.?time pass|verification code/i.test(raw)) return skipped('OTP, money has not moved')
  if (/\b(failed|declined|unsuccessful)\b/i.test(raw)) return skipped('Failed payment')
  if (/will be debited|collect request|has requested|payment due|due on|pre-?approved|\boffer\b/i.test(raw)) {
    return skipped('Request, bill or promo. Money has not moved')
  }

  const amountText = raw.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1]
  const amount = amountText ? Number.parseFloat(amountText.replace(/,/g, '')) : 0
  if (!(amount > 0)) return skipped('No amount found')

  const creditAt = raw.search(/\b(credited|received|refund(ed)?|reversed|deposited)\b/i)
  const debitAt = raw.search(/\b(debited|sent|spent|paid|withdrawn|withdrawal|purchase)\b/i)
  if (creditAt < 0 && debitAt < 0) return skipped('No credit or debit wording')
  const type = debitAt >= 0 && (creditAt < 0 || debitAt < creditAt) ? 'out' : 'in'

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
