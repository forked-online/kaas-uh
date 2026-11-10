import { isDate } from './dates'
import { makeTxn } from './ledger'
import { balances } from './shared'
import type { AppState, Settlement } from './types'

export const MAX_SETTLEMENTS = 5_000
const ME = 'me'
const wholeAmount = (x: number) => Number.isSafeInteger(x) && x > 0 && x <= 1_000_000_000_000
const knownParty = (s: AppState, id: string) => id === ME || s.people.some((p) => p.id === id)
const expenseIds = (s: AppState, scope: Set<string> | null, eventId?: string) => s.sharedExpenses.filter((x) => eventId ? x.eventId === eventId : !scope || scope.has(x.eventId))

export interface Transfer { from: string; to: string; amount: number }
export interface SettlementScope { eventId?: string; groupId?: string; simplify?: boolean }

function scoped(s: AppState, scope: SettlementScope) {
  const event = scope.eventId ? s.events.find((e) => e.id === scope.eventId) : undefined
  const group = scope.groupId ? s.groups.find((g) => g.id === scope.groupId) : undefined
  if (scope.eventId && !event) throw new Error('This event no longer exists')
  if (scope.groupId && !group) throw new Error('This group no longer exists')
  if (event && group && event.groupId !== group.id) throw new Error('That event is not in this group')
  const groupId = group?.id ?? event?.groupId ?? null
  const eventIds = scope.eventId ? new Set([scope.eventId]) : groupId ? new Set(s.events.filter((e) => e.groupId === groupId).map((e) => e.id)) : null
  return { event, groupId, eventIds, settlements: s.settlements.filter((x) => scope.eventId ? x.eventId === scope.eventId : groupId ? x.groupId === groupId : true) }
}

function netTransfers(net: Map<string, number>): Transfer[] {
  const debtors = [...net].filter(([, n]) => n < 0).map(([id, n]) => ({ id, left: -n })).sort((a, b) => b.left - a.left || a.id.localeCompare(b.id))
  const creditors = [...net].filter(([, n]) => n > 0).map(([id, n]) => ({ id, left: n })).sort((a, b) => b.left - a.left || a.id.localeCompare(b.id))
  const out: Transfer[] = []
  let d = 0
  let c = 0
  while (d < debtors.length && c < creditors.length) {
    const amount = Math.min(debtors[d]!.left, creditors[c]!.left)
    out.push({ from: debtors[d]!.id, to: creditors[c]!.id, amount })
    debtors[d]!.left -= amount
    creditors[c]!.left -= amount
    if (debtors[d]!.left === 0) d++
    if (creditors[c]!.left === 0) c++
  }
  return out
}

function directTransfers(s: AppState, scope: SettlementScope): Transfer[] {
  const { eventIds, settlements } = scoped(s, scope)
  const owing = new Map<string, number>()
  for (const x of expenseIds(s, eventIds, scope.eventId)) for (const sh of x.shares) {
    if (sh.who === x.paidBy) continue
    const key = `${sh.who}\0${x.paidBy}`
    owing.set(key, (owing.get(key) ?? 0) + sh.amount)
  }
  for (const item of settlements) {
    const key = `${item.from}\0${item.to}`
    if (owing.has(key)) owing.set(key, Math.max(0, owing.get(key)! - item.amount))
  }
  return [...owing].filter(([, amount]) => amount > 0).map(([pair, amount]) => {
    const [from, to] = pair.split('\0')
    return { from: from!, to: to!, amount }
  }).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to))
}

/** Returns transfers left after recorded settlements. Simplified mode needs at most people-1 payments. */
export function settlementPlan(s: AppState, scope: SettlementScope = {}): Transfer[] {
  const { event } = scoped(s, scope)
  const simplify = scope.simplify ?? event?.simplify ?? true
  if (!simplify) return directTransfers(s, scope)
  return netTransfers(balances(s, { ...(scope.eventId ? { eventId: scope.eventId } : {}), ...(scope.groupId ? { groupId: scope.groupId } : {}) }).net)
}

/** A credit from a named member is suggested only when one event's current plan includes that exact transfer. */
export function settlementFromSms(s: AppState, payee: string, amount: number) {
  const key = payee.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (!key || !wholeAmount(amount)) return null
  const people = [...s.people].sort((a, b) => b.name.length - a.name.length)
  for (const event of s.events) {
    if (event.archivedAt) continue
    const transfer = settlementPlan(s, { eventId: event.id }).find((x) => x.to === ME && x.amount >= amount && people.some((p) => p.id === x.from && key.includes(p.name.toLowerCase().replace(/[^a-z0-9]/g, ''))))
    if (transfer) return { personId: transfer.from, eventId: event.id, groupId: event.groupId, amount: Math.min(amount, transfer.amount) }
  }
  return null
}

export interface SettlementInput extends Transfer {
  groupId: string | null
  eventId: string | null
  date: string
  note: string
  messageId?: string | null
}

function appliesTo(s: AppState, item: Settlement, scope: SettlementScope) {
  const { groupId } = scoped(s, scope)
  return scope.eventId ? item.eventId === scope.eventId
    : scope.groupId ? item.groupId === groupId
      : true
}

export function addSettlement(s: AppState, input: SettlementInput): AppState {
  if (s.settlements.length >= MAX_SETTLEMENTS) throw new Error(`Kaasu holds up to ${MAX_SETTLEMENTS} settlements`)
  if (!knownParty(s, input.from) || !knownParty(s, input.to) || input.from === input.to) throw new Error('Choose two different people')
  if (!wholeAmount(input.amount)) throw new Error('Enter a valid amount')
  if (!isDate(input.date)) throw new Error('Enter a real date')
  if (input.note.length > 500) throw new Error('Keep the note under 500 characters')
  let event: AppState['events'][number] | undefined
  if (input.eventId) {
    event = s.events.find((e) => e.id === input.eventId)
    if (!event) throw new Error('This event no longer exists')
    if (event.groupId !== input.groupId) throw new Error('Choose the event’s group')
  }
  if (input.groupId && !s.groups.some((g) => g.id === input.groupId)) throw new Error('This group no longer exists')
  if (!input.groupId && !input.eventId) throw new Error('Choose a group or event to settle')
  const scope: SettlementScope = input.eventId ? { eventId: input.eventId, simplify: event?.simplify } : { groupId: input.groupId! }
  const remaining = settlementPlan(s, scope)
  const available = remaining.filter((x) => x.from === input.from && x.to === input.to).reduce((n, x) => n + x.amount, 0)
  if (input.amount > available) throw new Error('That is more than the outstanding amount between them')
  let messageId = input.messageId ?? null
  let messages = s.messages
  if (messageId) {
    const message = s.messages.find((m) => m.id === messageId)
    if (!message || message.status !== 'pending' || message.type !== 'in') throw new Error('This message was already handled')
    messages = s.messages.map((m) => m.id === messageId ? { ...m, status: 'logged' as const } : m)
  }
  const id = crypto.randomUUID()
  const settlement: Settlement = { id, groupId: input.groupId, eventId: input.eventId, from: input.from, to: input.to, amount: input.amount, date: input.date, note: input.note.trim(), txnId: null, messageId }
  let txns = s.txns
  let txnId: string | null = null
  if (input.from === ME || input.to === ME) {
    const txn = makeTxn({
      type: input.from === ME ? 'out' : 'in', amount: input.amount,
      categoryId: input.from === ME ? 'settlement-out' : 'settlement-in', payee: input.from === ME ? 'Settlement paid' : 'Settlement received',
      note: input.note.trim(), date: input.date, source: messageId ? 'sms' : 'manual',
      ...(messageId ? { messageId } : {}), settlementId: id,
    })
    txnId = txn.id
    txns = [...txns, txn]
  }
  return { ...s, messages, txns, settlements: [...s.settlements, { ...settlement, txnId }] }
}

export function settlementTotals(s: AppState, personId: string): { paid: number; received: number; net: number } {
  let paid = 0
  let received = 0
  for (const x of s.settlements) {
    if (x.from === personId) paid += x.amount
    if (x.to === personId) received += x.amount
  }
  return { paid, received, net: received - paid }
}
