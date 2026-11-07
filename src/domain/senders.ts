/**
 * Who may be read. android/app/src/main/java/app/kaasu/SenderRules.java holds the same rule, and that copy is the one
 * that decides what reaches JavaScript. android/app/src/test/resources/sender-cases.tsv keeps the two in agreement.
 */
export const MAX_SENDERS = 500
export const MAX_SENDER_NAME = 64
export const MAX_KNOWN_SENDERS = 1500

const clean = (address: string) => address.replace(/[^A-Za-z0-9+-]/g, '').toUpperCase()
const isPersonalClean = (text: string) => /^\+?\d{10,}$/.test(text.replace(/-/g, ''))

export const isPersonalNumber = (address: string) => isPersonalClean(clean(address))

/** The name without a 2-character prefix or 1-character suffix, or null when it must never be offered. */
export function coreSender(address: string): string | null {
  if (address.length > MAX_SENDER_NAME) return null
  const text = clean(address)
  if (isPersonalClean(text)) return null
  const parts = text.replace(/\+/g, '').split('-').filter(Boolean)
  if (parts.length > 1 && parts[0]?.length === 2) parts.shift()
  if (parts.length > 1 && parts.at(-1)?.length === 1) parts.pop()
  const core = parts.join('')
  return core && !isPersonalClean(core) ? core : null
}

export const isValidCore = (name: string) => coreSender(name) === name

/** What the user typed, as native code's `contains` wants it, or null if nothing usable is left. */
export function senderFilter(text: string): string | null {
  const filter = text.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
  return filter && filter.length <= MAX_SENDER_NAME ? filter : null
}
export const validSenderFilter = (text: unknown): text is string =>
  typeof text === 'string' && text.length <= MAX_SENDER_NAME && /^[A-Z0-9]+$/.test(text)
export const validKnownList = (names: unknown): names is string[] =>
  Array.isArray(names) && names.length <= MAX_KNOWN_SENDERS && names.every((n) => typeof n === 'string' && isValidCore(n))

export const validSenderList = (names: unknown): names is string[] =>
  Array.isArray(names) && names.length >= 1 && names.length <= MAX_SENDERS && names.every((n) => typeof n === 'string' && isValidCore(n))

// A suggestion only, always unticked. These fragments are from memory and unverified on a real phone.
const BANK_WORDS = /BANK|BNK|HDFC|ICICI|SBI|AXIS|KOTAK|IDFC|INDUS|YESB|FEDBK|FEDERAL|CANARA|CANBK|PNB|UNION|BARODA|IDBI|RBL|HSBC|CITI|AMEX|PAYTM|PHONEPE|GPAY|BHIM/
export const isLikelyBank = (core: string) => BANK_WORDS.test(core)
