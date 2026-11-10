import type { AppState, PayeeAlias } from './types'

export const MAX_PAYEE_ALIASES = 500
const validName = (name: string) => name.length <= 500 && !!name.trim() && name.trim().toLowerCase() !== 'unknown payee'

export function validAliases(aliases: readonly PayeeAlias[]) {
  if (aliases.length > MAX_PAYEE_ALIASES) return false
  const parents = new Map<string, string>()
  for (const a of aliases) {
    if (!validName(a.name) || !validName(a.alias) || a.name === a.alias || parents.has(a.alias)) return false
    parents.set(a.alias, a.name)
  }
  for (const alias of parents.keys()) {
    const seen = new Set<string>()
    let current: string | undefined = alias
    while (current !== undefined) {
      if (seen.has(current)) return false
      seen.add(current)
      current = parents.get(current)
    }
  }
  return true
}

export function savePayeeRule(state: AppState, name: string, category: string): AppState {
  const key = name.replace(/@.*$/, '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const direction = payeeHistory(state, name).entries.some((t) => t.type === 'out') ? 'out' : 'in'
  if (unknown(name) || key.length < 3 || key.length > 80 || !/[a-z]/.test(key) || !state.categories.some((c) => c.id === category && c.kind === direction)) throw new Error('Choose a valid payee and category')
  return { ...state, rules: { ...state.rules, [key]: category } }
}

const unknown = (name: string) => !name.trim() || name.trim().toLowerCase() === 'unknown payee'
function root(parents: Map<string, string>, name: string) {
  const seen = new Set<string>()
  while (parents.has(name) && !seen.has(name)) {
    seen.add(name)
    name = parents.get(name)!
  }
  return name
}
export const canonicalPayee = (state: AppState, name: string, parents = new Map(state.payeeAliases.map((a) => [a.alias, a.name]))) => root(parents, name)

export function mergePayee(state: AppState, name: string, alias: string): AppState {
  const target = canonicalPayee(state, name)
  const source = canonicalPayee(state, alias)
  if (state.payeeAliases.length >= MAX_PAYEE_ALIASES) throw new Error('You can merge at most 500 payee names')
  const payeeAliases = [...state.payeeAliases, { id: crypto.randomUUID(), name: target, alias: source }]
  if (target === source || !validAliases(payeeAliases)) throw new Error('Choose a valid payee group')
  return { ...state, payeeAliases }
}
export const unmergePayee = (state: AppState, alias: string): AppState => ({ ...state, payeeAliases: state.payeeAliases.filter((a) => a.alias !== alias) })

export function payeeHistory(state: AppState, name: string, parents = new Map(state.payeeAliases.map((a) => [a.alias, a.name]))) {
  const target = root(parents, name)
  const entries = unknown(name) ? [] : state.txns.filter((t) => !unknown(t.payee) && root(parents, t.payee) === target)
  let spent = 0, received = 0, lent = 0, repaid = 0
  let overflow = false
  const add = (a: number, b: number) => {
    if (!Number.isSafeInteger(a + b)) { overflow = true; return Number.MAX_SAFE_INTEGER }
    return a + b
  }
  let spendingCount = 0
  let count = 0
  const monthly = new Map<string, number>()
  const mix = new Map<string, number>()
  const byId = new Map(state.txns.map((t) => [t.id, t]))
  const refunds = new Map<string, number>()
  const purchaseIds = new Set(entries.map((t) => t.id))
  for (const t of state.txns) if (t.refundOf && purchaseIds.has(t.refundOf)) refunds.set(t.refundOf, add(refunds.get(t.refundOf) ?? 0, t.amount))
  for (const t of entries) {
    if (t.cashKind === 'withdrawal' || t.cashKind === 'adjustment-in') continue
    if (t.categoryId === 'settlement-out' || t.categoryId === 'settlement-in') continue
    if (t.refundOf && byId.has(t.refundOf) && !purchaseIds.has(t.refundOf)) continue
    count++
    if (t.refundOf && byId.has(t.refundOf)) continue
    if (t.categoryId === 'lent') lent = add(lent, t.amount)
    else if (t.categoryId === 'repay') repaid = add(repaid, t.amount)
    else if (t.type === 'out') {
      const amount = t.amount - (refunds.get(t.id) ?? 0)
      spent = add(spent, amount)
      spendingCount++
      const month = t.date.slice(0, 7)
      monthly.set(month, add(monthly.get(month) ?? 0, amount))
      mix.set(t.categoryId, add(mix.get(t.categoryId) ?? 0, amount))
    }
    else received = add(received, t.amount)
  }
  return { entries, count, spent, received, lent, repaid, overflow, average: spendingCount ? Math.round(spent / spendingCount) : 0,
    last: entries.map((t) => t.date).sort().at(-1), months: [...monthly].sort(([a], [b]) => a.localeCompare(b)).map(([month, value]) => ({ month, spent: value })),
    categories: [...mix].map(([id, amount]) => ({ id, amount })) }
}
