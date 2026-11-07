export type ParsedSms =
  | { kind: 'skipped'; reason: string }
  | { kind: 'bill'; amount: number; dueDate: string | null; account: string | null }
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

function dueDate(raw: string, receivedAt?: number): string | null {
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
  const part = raw.match(/\b(?:due\s*(?:on|date|by)?|pay(?:able)?\s+by)\s*[:\-]?\s*((?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/ ](?:\d{1,2}|[a-z]{3,9})[-/ ]\d{2,4}|[a-z]{3,9}\s+\d{1,2},?\s+\d{2,4}|\d{1,2}[- ](?:[a-z]{3,9})|[a-z]{3,9}\s+\d{1,2}))\b/i)?.[1]
  if (!part) return null
  const tokens = part.replace(/,/g, '').split(/[-/\s]+/)
  const [a = '', b = '', c = ''] = tokens
  const monthNumber = (s: string) => /^\d+$/.test(s) ? Number(s) : months.indexOf(s.slice(0, 3).toLowerCase()) + 1
  const yearFirst = a.length === 4
  const monthFirst = /^[a-z]/i.test(a)
  const reference = receivedAt === undefined ? null : new Date(receivedAt)
  let year = c ? Number(yearFirst ? a : c) + (!yearFirst && c.length === 2 ? 2000 : 0) : reference && Number.isFinite(reference.getTime()) ? reference.getFullYear() : 0
  const month = monthNumber(yearFirst ? b : monthFirst ? a : b)
  const day = Number(yearFirst ? c : monthFirst ? b : a)
  if (!c && reference && year >= 2000 && Date.UTC(year, month - 1, day) < Date.UTC(reference.getFullYear(), reference.getMonth(), reference.getDate()) - 60 * 86400000) year++
  if (!c && year >= 2000 && month === 2 && day === 29) {
    while (year <= 9999 && new Date(Date.UTC(year, 1, 29)).getUTCMonth() !== 1) year++
  }
  if (year < 2000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** Prefer missing a withdrawal over silently treating another payment as cash. */
export function cashWithdrawal(input: string): boolean {
  const raw = input.slice(0, MAX_SMS_LENGTH)
  return /\batm\b|\bcash\s+(?:withdrawal|withdrawn)\b/i.test(raw) &&
    /\b(withdrawn|withdrawal|wdl)\b/i.test(raw) &&
    !/\b(reversed|reversal|reverted|refund(?:ed)?|credited|could not|not processed|unable|insufficient)\b/i.test(raw) &&
    !/\b(limit|use upi|offer)\b/i.test(raw) &&
    !/\b(upi|vpa|neft|imps|nach|emi|sip|mandate|wallet|pos|purchase|spent)\b/i.test(raw)
}

export function parseSms(input: string, receivedAt?: number): ParsedSms {
  const raw = input.slice(0, MAX_SMS_LENGTH)
  if (/\botp\b|one.?time pass|verification code/i.test(raw)) return skipped('OTP, money has not moved')
  if (/\b(failed|declined|unsuccessful|could not|not processed)\b/i.test(raw)) return skipped('Failed payment')
  if (/will be debited|collect request|has requested|pre-?approved|\boffer\b/i.test(raw)) {
    return skipped('Request, bill or promo. Money has not moved')
  }

  const dueAt = raw.search(/\b(?:due|pay(?:able)?\s+by)\b/i)
  const isBill = dueAt >= 0 && /\b(payment due|due on|due date|due by|bill of|total(?:\s+(?:amount|amt))?\s+(?:due|payable)|min(?:imum)?(?:\s+(?:amount|amt))?\s+due|pay(?:able)?\s+by)\b/i.test(raw)
  const completed = [...raw.matchAll(/\b(?:debited|debit(?!\s+card)|sent|spent|paid|withdrawn|credited|received|purchase|deposited|refunded|reversed|successful(?:ly)?|thank you for your payment)\b(?!\s+after\s+due\s+date\b)/gi)].some((m) => {
    if (dueAt >= 0 && m.index >= dueAt) return false
    const separators = [...raw.slice(0, m.index).matchAll(/[;\n]|(?<!\bRs)\.(?=\s)/gi)]
    const start = (separators.at(-1)?.index ?? -1) + 1
    const tail = raw.slice(m.index).search(/[;\n]|\.(?=\s|$)/)
    const clause = raw.slice(start, tail < 0 ? raw.length : m.index + tail)
    return /(?:\brs\b|\binr\b|₹)/i.test(clause)
  })
  const loanOffer = /\bget\b[^.]{0,100}\bloan\b/i.test(raw) && !/(?:a\/c|acct|account|card)\s*(?:no\.?\s*)?[x*.]*\d{3,4}/i.test(raw) && !/\bemi\b[^.]{0,30}(?:rs\.?|inr|₹)\s*[\d,]+/i.test(raw)
  if (isBill && !completed && (/\b(?:cashback|win)\b|\bget\s+\d+(?:\.\d+)?\s*%|of your choice/i.test(raw) || loanOffer)) return skipped('Request, bill or promo. Money has not moved')
  const total = isBill && !completed ? raw.match(/\btotal(?:\s+(?:amount|amt))?\s+(?:due|payable)\s*[:\-]?\s*(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1] ?? raw.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)\s+total(?:\s+(?:amount|amt))?\s+(?:due|payable)\b/i)?.[1] : undefined
  const amounts = [...raw.matchAll(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/gi)].map((m) => Number.parseFloat(m[1]!.replace(/,/g, '')))
  const amountText = total ?? (isBill && !completed && /\bmin(?:imum)?(?:\s+(?:amount|amt))?\s+due\b/i.test(raw) ? String(Math.max(...amounts, 0)) : undefined) ?? raw.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1]
  const amount = amountText ? Number.parseFloat(amountText.replace(/,/g, '')) : 0
  if (!(amount > 0)) return skipped('No amount found')

  if (isBill && !completed) return {
    kind: 'bill', amount, dueDate: dueDate(raw, receivedAt),
    account: raw.match(/(?:a\/c|acct|account|card)\s*(?:no\.?\s*)?[x*.]*(\d{3,4})/i)?.[1] ?? null,
  }

  const creditAt = raw.search(/\b(credited|received|refund(ed)?|reversed|reversal|deposited)\b/i)
  let debitAt = raw.search(/\b(debited|debit(?!\s+card)|sent|spent|paid|withdrawn|purchase|used\s+for)\b/i)
  if (debitAt < 0 && creditAt < 0) debitAt = raw.search(/\b(?:successful(?:ly)?|thank you for your payment)\b/i)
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
