import { prettyPayee } from './parser'
import type { AppState } from './types'

export function savePayeeRule(state: AppState, name: string, category: string): AppState {
  const key = prettyPayee(name).replace(/@.*$/, '').toLowerCase().replace(/[^a-z0-9]/g, '')
  if (unknown(name) || key.length < 3 || key.length > 80 || !/[a-z]/.test(key) || !state.categories.some((c) => c.id === category)) throw new Error('Choose a valid payee and category')
  return { ...state, rules: { ...state.rules, [key]: category } }
}

const unknown = (name: string) => !name.trim() || name.trim().toLowerCase() === 'unknown payee'
const canonical = (state: AppState, name: string) => state.payeeAliases.find((a) => a.alias === name)?.name ?? name

export function mergePayee(state: AppState, name: string, alias: string): AppState {
  const target = canonical(state, name)
  if (unknown(target) || unknown(alias) || target === alias || state.payeeAliases.some((a) => a.name === alias || a.alias === alias)) throw new Error('Choose an unmerged payee')
  return { ...state, payeeAliases: [...state.payeeAliases, { id: crypto.randomUUID(), name: target, alias }] }
}
export const unmergePayee = (state: AppState, alias: string): AppState => ({ ...state, payeeAliases: state.payeeAliases.filter((a) => a.alias !== alias) })

export function payeeHistory(state: AppState, name: string) {
  const target = canonical(state, name)
  const entries = unknown(name) ? [] : state.txns.filter((t) => !unknown(t.payee) && canonical(state, t.payee) === target)
  let spent = 0, received = 0, lent = 0, repaid = 0
  let spendingCount = 0
  const monthly = new Map<string, number>()
  const mix = new Map<string, number>()
  for (const t of entries) {
    if (t.cashKind && t.cashKind !== 'spend') continue
    if (t.categoryId === 'lent') lent += t.amount
    else if (t.categoryId === 'repay') repaid += t.amount
    else if (t.type === 'out') {
      spent += t.amount
      spendingCount++
      const month = t.date.slice(0, 7)
      monthly.set(month, (monthly.get(month) ?? 0) + t.amount)
      mix.set(t.categoryId, (mix.get(t.categoryId) ?? 0) + t.amount)
    }
    else received += t.amount
  }
  return { entries, count: entries.length, spent, received, lent, repaid, average: spendingCount ? Math.round(spent / spendingCount) : 0,
    last: entries.map((t) => t.date).sort().at(-1), months: [...monthly].sort(([a], [b]) => a.localeCompare(b)).map(([month, value]) => ({ month, spent: value })),
    categories: [...mix].map(([id, amount]) => ({ id, amount })) }
}
