import { isDate } from './dates'
import { deleteSharedExpense, makeTxn, removeTxns } from './ledger'
import { formatInr } from './money'
import type { AppState, Share, SharedExpense, Txn } from './types'

export { deleteSharedExpense }

export const MAX_SHARED_EXPENSES = 5_000
/** Every event member (MAX_MEMBERS, 50) plus the user. A literal, because people.ts and this file import each other. */
export const MAX_SHARES = 51
export const MAX_WEIGHT = 1_000
const MAX_AMOUNT = 1_000_000_000_000
const ME = 'me'

const newId = () => crypto.randomUUID()
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0)
const isWhole = (x: unknown): x is number => Number.isSafeInteger(x)

/** Remainder order: the payer first if they take part, then everyone else in the given order. */
const tieOrder = (order: readonly string[], payer: string) => {
  const at = order.indexOf(payer)
  return at < 0 ? order.map((_, i) => i) : [at, ...order.map((_, i) => i).filter((i) => i !== at)]
}

/** floor(total ÷ n) each, and the remaining paise one each in tie order, so the shares always sum to the total. */
export function splitEqual(total: number, order: readonly string[], payer: string): number[] {
  if (!order.length) return []
  const base = Math.floor(total / order.length)
  const out = order.map(() => base)
  for (const i of tieOrder(order, payer).slice(0, total - base * order.length)) out[i]! += 1
  return out
}

/**
 * Largest-remainder method. Weights are whole numbers up to MAX_WEIGHT and totals up to ₹1e10, so total × weight stays
 * below 2^53 and every step is exact integer arithmetic.
 */
export function splitShares(total: number, weights: readonly number[], order: readonly string[], payer: string): number[] {
  const all = sum(weights)
  if (!order.length || all <= 0) return order.map(() => 0)
  const out = weights.map((w) => Math.floor((total * w) / all))
  const rest = weights.map((w, i) => total * w - out[i]! * all)
  const rank = tieOrder(order, payer)
  const ranked = [...rank].sort((a, b) => rest[b]! - rest[a]! || rank.indexOf(a) - rank.indexOf(b))
  for (const i of ranked.slice(0, total - sum(out))) out[i]! += 1
  return out
}

/** What an exact split still has to place. Negative means the amounts go over the total. */
export const exactLeft = (total: number, amounts: readonly number[]) => total - sum(amounts)
export function validateExact(total: number, amounts: readonly number[]) {
  const left = exactLeft(total, amounts)
  if (left > 0) throw new Error(`${formatInr(left)} left to split`)
  if (left < 0) throw new Error(`${formatInr(-left)} over the total`)
}

export const myShare = (x: SharedExpense) => x.shares.find((sh) => sh.who === ME)?.amount ?? 0

export interface ExpenseInput {
  eventId: string
  paidBy: string
  total: number
  date: string
  payee: string
  note: string
  method: SharedExpense['method']
  /** The category of the user's share entry. */
  categoryId: string
  /** In order. `amount` is read for exact, `weight` for shares. */
  participants: { who: string; amount?: number; weight?: number }[]
  messageId?: string | null
}

/** The current members and 'me', plus anyone already on this expense, so people who left can stay on old bills. */
function checkInput(s: AppState, x: ExpenseInput, existing?: SharedExpense): Share[] {
  const event = s.events.find((e) => e.id === x.eventId)
  if (!event) throw new Error('This event no longer exists')
  if (!isWhole(x.total) || x.total <= 0 || x.total > MAX_AMOUNT) throw new Error('Enter a valid amount')
  if (!isDate(x.date)) throw new Error('Enter a real date')
  if (x.payee.length > 500 || x.note.length > 500) throw new Error('Keep the payee and note under 500 characters')
  const allowed = new Set([ME, ...event.memberIds, ...(existing ? [existing.paidBy, ...existing.shares.map((sh) => sh.who)] : [])])
  if (!allowed.has(x.paidBy)) throw new Error('The payer must be you or a member of the event')
  const who = x.participants.map((p) => p.who)
  if (!who.length) throw new Error('Choose who shares this')
  if (who.length > MAX_SHARES) throw new Error(`Up to ${MAX_SHARES} people can share an expense`)
  if (new Set(who).size !== who.length) throw new Error('Someone is in the split twice')
  if (who.some((w) => !allowed.has(w))) throw new Error('Everyone in the split must be you or a member of the event')
  if (x.method === 'equal') return splitEqual(x.total, who, x.paidBy).map((amount, i) => ({ who: who[i]!, amount }))
  if (x.method === 'shares') {
    const weights = x.participants.map((p) => p.weight)
    if (!weights.every((w): w is number => isWhole(w) && w >= 1 && w <= MAX_WEIGHT)) throw new Error(`Give each person a share from 1 to ${MAX_WEIGHT}`)
    return splitShares(x.total, weights, who, x.paidBy).map((amount, i) => ({ who: who[i]!, amount, weight: weights[i]! }))
  }
  if (x.method !== 'exact') throw new Error('Choose how to split')
  const amounts = x.participants.map((p) => p.amount)
  if (!amounts.every((a): a is number => isWhole(a) && a >= 0 && a <= MAX_AMOUNT)) throw new Error('Enter a valid amount for each person')
  validateExact(x.total, amounts)
  return amounts.map((amount, i) => ({ who: who[i]!, amount }))
}
function checkCategory(s: AppState, categoryId: string) {
  if (!s.categories.some((c) => c.id === categoryId && c.kind === 'out')) throw new Error('Choose a spending category for your share')
}

const shareEntry = (x: SharedExpense, amount: number, categoryId: string): Txn => makeTxn({
  type: 'out', amount, categoryId, payee: x.payee, note: x.note, date: x.date, source: x.messageId ? 'sms' : 'manual',
  ...(x.messageId ? { messageId: x.messageId } : {}), sharedExpenseId: x.id,
})

export function addSharedExpense(s: AppState, input: ExpenseInput): { state: AppState; expense: SharedExpense } {
  if (s.sharedExpenses.length >= MAX_SHARED_EXPENSES) throw new Error(`Kaasu holds up to ${MAX_SHARED_EXPENSES} shared expenses`)
  const shares = checkInput(s, input)
  const messageId = input.messageId ?? null
  if (messageId) {
    const m = s.messages.find((x) => x.id === messageId)
    if (!m) throw new Error('This message no longer exists')
    if (m.status !== 'pending' || m.type !== 'out') throw new Error('This message was already handled')
  }
  const base: SharedExpense = {
    id: newId(), eventId: input.eventId, paidBy: input.paidBy, total: input.total, date: input.date, payee: input.payee.trim(), note: input.note.trim(),
    method: input.method, shares, txnId: null, messageId,
  }
  const mine = myShare(base)
  if (mine > 0) checkCategory(s, input.categoryId)
  const txn = mine > 0 ? shareEntry(base, mine, input.categoryId) : null
  const expense = { ...base, txnId: txn?.id ?? null }
  const messages = messageId ? s.messages.map((m) => (m.id === messageId ? { ...m, status: 'logged' as const } : m)) : s.messages
  return { state: { ...s, messages, sharedExpenses: [...s.sharedExpenses, expense], txns: txn ? [...s.txns, txn] : s.txns }, expense }
}

/** The event and message stay. The share entry is updated in place, removed when the share is zero, or made when it appears. */
export function editSharedExpense(s: AppState, id: string, input: Omit<ExpenseInput, 'eventId' | 'messageId'>): AppState {
  const old = s.sharedExpenses.find((x) => x.id === id)
  if (!old) throw new Error('This shared expense no longer exists')
  const shares = checkInput(s, { ...input, eventId: old.eventId }, old)
  const next: SharedExpense = { ...old, paidBy: input.paidBy, total: input.total, date: input.date, payee: input.payee.trim(), note: input.note.trim(), method: input.method, shares }
  const mine = myShare(next)
  if (mine > 0) checkCategory(s, input.categoryId)
  const current = old.txnId ? s.txns.find((t) => t.id === old.txnId) : undefined
  let txns = s.txns
  let txnId: string | null = null
  if (mine > 0 && current) {
    txns = s.txns.map((t) => (t.id === current.id ? { ...t, amount: mine, categoryId: input.categoryId, payee: next.payee, note: next.note, date: next.date } : t))
    txnId = current.id
  } else if (mine > 0) {
    const txn = shareEntry(next, mine, input.categoryId)
    txns = [...s.txns, txn]
    txnId = txn.id
  } else if (current) txns = removeTxns(s.txns, new Set([current.id]))
  return { ...s, txns, sharedExpenses: s.sharedExpenses.map((x) => (x.id === id ? { ...next, txnId } : x)) }
}

export interface Balances {
  /** Positive: this party is owed overall. Includes 'me'. Sums to zero. */
  net: Map<string, number>
  /** Positive: this person owes the user. Debts between two other people don't appear. */
  withMe: Map<string, number>
}

export interface GroupSummary {
  /** Full amounts across the group's shared bills. */
  total: number
  /** Amount represented in your personal spending ledger. */
  myShare: number
  byEvent: { eventId: string; total: number; myShare: number }[]
  byMember: { personId: string; share: number }[]
  byCategory: { categoryId: string; amount: number }[]
}
const safeAdd = (a: number, b: number) => {
  const total = a + b
  if (!Number.isSafeInteger(total)) throw new Error('Group total is too large to calculate safely')
  return total
}

/** Totals across a group; personal spending comes from the linked share entries, not the whole bill. */
export function groupSummary(s: AppState, groupId: string): GroupSummary {
  if (!s.groups.some((g) => g.id === groupId)) throw new Error('This group no longer exists')
  const eventIds = new Set(s.events.filter((e) => e.groupId === groupId).map((e) => e.id))
  const expenses = s.sharedExpenses.filter((x) => eventIds.has(x.eventId))
  const eventTotals = new Map<string, { total: number; myShare: number }>()
  const memberTotals = new Map<string, number>()
  let total = 0
  let yours = 0
  for (const x of expenses) {
    const mine = myShare(x)
    total = safeAdd(total, x.total)
    yours = safeAdd(yours, mine)
    const event = eventTotals.get(x.eventId) ?? { total: 0, myShare: 0 }
    event.total = safeAdd(event.total, x.total)
    event.myShare = safeAdd(event.myShare, mine)
    eventTotals.set(x.eventId, event)
    for (const share of x.shares) if (share.who !== 'me') memberTotals.set(share.who, safeAdd(memberTotals.get(share.who) ?? 0, share.amount))
  }
  const txns = new Map(s.txns.map((t) => [t.id, t]))
  const categoryTotals = new Map<string, number>()
  for (const x of expenses) {
    const txn = x.txnId ? txns.get(x.txnId) : undefined
    if (txn) categoryTotals.set(txn.categoryId, safeAdd(categoryTotals.get(txn.categoryId) ?? 0, txn.amount))
  }
  return {
    total, myShare: yours,
    byEvent: [...eventTotals].map(([eventId, value]) => ({ eventId, ...value })),
    byMember: [...memberTotals].sort(([a], [b]) => a.localeCompare(b)).map(([personId, share]) => ({ personId, share })),
    byCategory: [...categoryTotals].map(([categoryId, amount]) => ({ categoryId, amount })),
  }
}

/** Every expense in scope: one event, every event in a group, or all of them. Recorded settlements adjust the balance. */
export function balances(s: AppState, scope: { eventId?: string; groupId?: string } = {}): Balances {
  const inGroup = scope.groupId ? new Set(s.events.filter((e) => e.groupId === scope.groupId).map((e) => e.id)) : null
  const net = new Map<string, number>()
  const withMe = new Map<string, number>()
  const add = (map: Map<string, number>, key: string, amount: number) => map.set(key, (map.get(key) ?? 0) + amount)
  for (const x of s.sharedExpenses) {
    if (scope.eventId && x.eventId !== scope.eventId) continue
    if (inGroup && !inGroup.has(x.eventId)) continue
    for (const sh of x.shares) {
      if (sh.who === x.paidBy) continue
      add(net, sh.who, -sh.amount)
      add(net, x.paidBy, sh.amount)
      if (x.paidBy === ME) add(withMe, sh.who, sh.amount)
      else if (sh.who === ME) add(withMe, x.paidBy, -sh.amount)
    }
  }
  for (const x of s.settlements) {
    if (scope.eventId ? x.eventId !== scope.eventId : inGroup ? x.groupId !== scope.groupId : scope.groupId ? x.groupId !== scope.groupId : false) continue
    add(net, x.from, x.amount)
    add(net, x.to, -x.amount)
    if (x.from === ME) add(withMe, x.to, x.amount)
    else if (x.to === ME) add(withMe, x.from, -x.amount)
  }
  return { net, withMe }
}

/** What this person owes the user (positive) per event they share expenses in, and over all of them. */
export function personShared(s: AppState, personId: string) {
  const byEvent: { eventId: string; amount: number }[] = []
  const byGroup: { groupId: string; amount: number }[] = []
  for (const group of s.groups) {
    if (!s.events.some((e) => e.groupId === group.id && s.sharedExpenses.some((x) => x.eventId === e.id && inExpense(x, personId)))) continue
    byGroup.push({ groupId: group.id, amount: balances(s, { groupId: group.id }).withMe.get(personId) ?? 0 })
  }
  for (const e of s.events) {
    if (e.groupId) continue
    if (!s.sharedExpenses.some((x) => x.eventId === e.id && (x.paidBy === personId || x.shares.some((sh) => sh.who === personId)))) continue
    byEvent.push({ eventId: e.id, amount: balances(s, { eventId: e.id }).withMe.get(personId) ?? 0 })
  }
  return { byEvent, byGroup, total: sum([...byEvent, ...byGroup].map((x) => x.amount)) }
}

/** The people an expense names, so deleting a person can be refused. */
export const inExpense = (x: SharedExpense, personId: string) => x.paidBy === personId || x.shares.some((sh) => sh.who === personId)

/** Repoints a merged-away person. Two shares of one expense become one, summed, so the total still holds. */
export function mergeShares(x: SharedExpense, keepId: string, dropId: string): SharedExpense {
  if (!inExpense(x, dropId)) return x
  const shares: Share[] = []
  for (const sh of x.shares) {
    const who = sh.who === dropId ? keepId : sh.who
    const same = shares.find((y) => y.who === who)
    if (!same) shares.push({ ...sh, who })
    else {
      same.amount += sh.amount
      if (same.weight !== undefined && sh.weight !== undefined) same.weight = Math.min(MAX_WEIGHT, same.weight + sh.weight)
    }
  }
  return { ...x, paidBy: x.paidBy === dropId ? keepId : x.paidBy, shares }
}
