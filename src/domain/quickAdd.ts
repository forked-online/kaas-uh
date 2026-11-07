import { addDays, localDate } from './dates'
import { categoryFromRule } from './ledger'
import { parseRupees } from './money'
import type { AppState, Direction } from './types'

/** Shorter than a typical SMS, so every regex below runs on bounded input. */
export const MAX_QUICK_ADD = 120
const MONEY = /^[+-]?(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export interface QuickAddDraft {
  type: Direction
  amount: number
  payee: string
  date: string
}

export type QuickAddResult =
  | { ok: true; draft: QuickAddDraft; categoryId: string | null; fromRule: boolean }
  | { ok: false; reason: string }

const refuse = (reason: string): QuickAddResult => ({ ok: false, reason })

function validDate(text: string): boolean {
  const [year, month, day] = text.split('-').map(Number) as [number, number, number]
  if (year < 2000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/**
 * Reads a short phrase into a draft: one amount, at most one date, and the remaining words as the payee.
 * It refuses input it cannot read exactly, because guessing an amount or date would put the wrong number in the ledger.
 */
export function parseQuickAdd(s: AppState, text: string, today = localDate()): QuickAddResult {
  if (text.length > MAX_QUICK_ADD) return refuse(`Keep it under ${MAX_QUICK_ADD} characters.`)
  const tokens = text.trim().split(/\s+/).filter((token) => token !== '')
  const words: string[] = []
  let amount: { value: number; type: Direction } | null = null
  let date = today
  let dateSeen = false

  for (const token of tokens) {
    const lower = token.toLowerCase()
    if (lower === 'today' || lower === 'yesterday') {
      if (dateSeen) return refuse('Use one date, like today, yesterday or 2026-11-01.')
      date = lower === 'today' ? today : addDays(today, -1)
      dateSeen = true
      continue
    }
    if (ISO_DATE.test(token)) {
      if (dateSeen) return refuse('Use one date, like today, yesterday or 2026-11-01.')
      if (!validDate(token)) return refuse('That date is not valid. Use today, yesterday or 2026-11-01.')
      date = token
      dateSeen = true
      continue
    }
    if (/^[+-]?\d/.test(token)) {
      if (amount) return refuse('More than one amount. Use one number, like tea 20.')
      if (!MONEY.test(token)) return refuse('That amount is not clear. Use a number like 20 or 20.50.')
      const value = parseRupees(token.replace(/^[+-]/, ''))
      if (value === null) return refuse('That amount is not clear. Use a number like 20 or 20.50.')
      amount = { value, type: token.startsWith('+') ? 'in' : 'out' }
      continue
    }
    words.push(token)
  }

  const payee = words.join(' ')
  if (!payee) return refuse('Add what it was for, like tea 20.')
  if (!amount) return refuse('Add an amount, like tea 20.')
  const ruleId = categoryFromRule(s, payee)
  const categoryId = ruleId !== undefined && s.categories.some((c) => c.id === ruleId && c.kind === amount.type) ? ruleId : null
  return { ok: true, draft: { type: amount.type, amount: amount.value, payee, date }, categoryId, fromRule: categoryId !== null }
}
