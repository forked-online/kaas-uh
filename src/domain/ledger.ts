import { addCycle, dayOf, diffDays, localDate, monthOf } from './dates'
import { cashWithdrawal, parseSms, prettyPayee } from './parser'
import { isPersonalNumber } from './senders'
import { ingestBill } from './bills'
import { linkPerson } from './people'
import type {
  AppState, Category, Cycle, Debt, Decision, Direction, InboxMessage, Message, Subscription, Suggestion, Txn,
} from './types'

export const FIRST_SCAN_DAYS = 30
// Delayed SMS keep their send time, so rescan back this far. nativeId dedupe makes it safe.
const SCAN_OVERLAP_MS = 3 * 86_400_000
const MAX_AMOUNT = 1_000_000_000_000
const DUPLICATE_WINDOW_MS = 2 * 60_000
const MIN_RULE_KEY = 3

const out = (id: string, name: string, color: string, budget: number): Category => ({ id, name, color, budget, kind: 'out' })
const inc = (id: string, name: string, color: string): Category => ({ id, name, color, budget: 0, kind: 'in' })
const DEFAULT_CATEGORIES: Category[] = [
  out('food', 'Food & tea', '#ff9d5c', 0), out('groc', 'Groceries', '#b9cf5b', 0), out('trav', 'Travel', '#62c3e6', 0),
  out('bill', 'Rent & bills', '#a897ff', 0), out('subs', 'Subscriptions', '#f283bb', 0), out('shop', 'Shopping', '#e8c04f', 0),
  out('health', 'Health', '#5fdcb5', 0), out('fun', 'Going out', '#ff7f78', 0), out('misc', 'Other', '#b4adbd', 0),
  out('settlement-out', 'Settlement paid', '#b4adbd', 0),
  inc('sal', 'Salary', '#74dcb9'), inc('free', 'Freelance', '#8fe0a0'), inc('refund', 'Refund', '#8ec9b4'), inc('gift', 'Gift & other', '#c4d48f'), inc('settlement-in', 'Settlement received', '#b4adbd'),
]
const CUSTOM_COLORS = ['#7fb3ff', '#d6a4ff', '#ffb3c7', '#9fe870', '#ffd27f', '#7fe0e0']

export const emptyState = (): AppState => ({
  txns: [], subs: [], subDismissals: [], debts: [], people: [], groups: [], events: [], sharedExpenses: [], settlements: [], messages: [], payeeAliases: [], bills: [],
  categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
  rules: {},
  settings: {
    lastScanMs: 0, lastScanSkipped: 0, lastBackupDate: null, onboarded: false, smsEnabled: false,
    smsStartMs: null, smsPaused: false, smsSkipBeforeMs: null, approvedSenders: [], declinedSenders: [], pendingSenders: [], sendersCutOff: false, forgottenSmsIds: [], scanLog: [], billTrustedSenders: [], billDeclinedSenders: [], subReviewAt: null, lastUpgrade: null,
  },
})

const newId = () => crypto.randomUUID()
const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')
const must = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw new Error(`${what} no longer exists`)
  return value
}
const assertAmount = (amount: number) => {
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_AMOUNT) throw new Error('Enter a valid amount')
}
const replaceById = <T extends { id: string }>(list: T[], item: T) => list.map((x) => (x.id === item.id ? item : x))

// Inbox

export const scanSince = (s: AppState, now: number) =>
  s.settings.lastScanMs > 0 ? s.settings.lastScanMs - SCAN_OVERLAP_MS : now - FIRST_SCAN_DAYS * 86_400_000

export const nextScanSince = (since: number, lastDate: number) => Math.max(lastDate - 1, since + 1)

export function ingestInbox(s: AppState, inbox: InboxMessage[], now: number) {
  const messages = [...s.messages]
  let bills = s.bills
  let added = 0
  let skipped = 0
  const forgotten = new Set(s.settings.forgottenSmsIds)
  for (const item of [...inbox].sort((a, b) => a.date - b.date)) {
    if (forgotten.has(item.id) || messages.some((m) => m.nativeId === item.id)) continue
    const parsed = isPersonalNumber(item.address) ? null : parseSms(item.body, item.date)
    if (!parsed || parsed.kind === 'skipped') {
      skipped++
      continue
    }
    const amount = Math.round(parsed.amount * 100)
    if (!Number.isSafeInteger(amount) || amount > MAX_AMOUNT) {
      skipped++
      continue
    }
    if (parsed.kind === 'bill') {
      bills = ingestBill({ ...s, bills }, item, parsed, amount)
      continue
    }
    const duplicate = messages.some((m) =>
      parsed.ref
        ? m.ref === parsed.ref
        : m.amount === amount && m.type === parsed.type && Math.abs(m.receivedAt - item.date) <= DUPLICATE_WINDOW_MS,
    )
    messages.push({
      id: newId(), nativeId: item.id, from: item.address, body: item.body, receivedAt: item.date,
      status: duplicate ? 'duplicate' : 'pending',
      amount, type: parsed.type, ref: parsed.ref, account: parsed.account, payee: parsed.payee,
    })
    if (!duplicate) added++
  }
  return {
    state: { ...s, messages, bills, settings: { ...s.settings, lastScanMs: now, lastScanSkipped: skipped } },
    added, skipped,
  }
}

export const pendingMessages = (s: AppState) =>
  s.messages.filter((m) => m.status === 'pending').sort((a, b) => a.receivedAt - b.receivedAt)

const setMessageStatus = (s: AppState, id: string, status: Message['status']): AppState => ({
  ...s, messages: s.messages.map((m) => (m.id === id ? { ...m, status } : m)),
})
export const ignoreMessage = (s: AppState, id: string) => setMessageStatus(s, id, 'ignored')
export const restoreMessage = (s: AppState, id: string) => setMessageStatus(s, id, 'pending')

// Suggestions

const findSubscription = (s: AppState, payee: string) => {
  const key = normalize(payee)
  return s.subs.find((x) => x.active && normalize(x.match) !== '' && key.includes(normalize(x.match)))
}
const findDebt = (s: AppState, payee: string) => {
  const key = normalize(prettyPayee(payee))
  return openDebts(s).find((d) => normalize(d.match) !== '' && key.includes(normalize(d.match)))
}
/** The saved category for a payee, if a usable rule matches. */
export const categoryFromRule = (s: AppState, payee: string) => {
  const key = normalize(payee.split('@')[0] ?? payee)
  const hit = Object.keys(s.rules).filter((k) => k.length >= MIN_RULE_KEY && key.includes(k)).sort((a, b) => b.length - a.length)[0]
  const categoryId = hit ? s.rules[hit] : undefined
  return s.categories.some((c) => c.id === categoryId) ? categoryId : undefined
}

export function suggestDecision(s: AppState, m: Message): Suggestion {
  if (m.type === 'out' && cashWithdrawal(m.body)) return { kind: 'cash' }
  const debt = findDebt(s, m.payee)
  if (m.type === 'in') {
    if (debt) return { kind: 'repaid', debtId: debt.id }
    const rule = categoryFromRule(s, m.payee)
    return { kind: 'income', categoryId: rule ?? null, fromRule: !!rule }
  }
  const sub = findSubscription(s, m.payee)
  if (sub) return { kind: 'subscription', subscriptionId: sub.id }
  if (debt) return { kind: 'lent', debtId: debt.id }
  const rule = categoryFromRule(s, m.payee)
  return { kind: 'expense', categoryId: rule ?? null, fromRule: !!rule }
}

// Logging messages

export const makeTxn = (t: Omit<Txn, 'id'>): Txn => ({ id: newId(), ...t })

export function logMessage(s: AppState, messageId: string, d: Decision): AppState {
  const m = must(s.messages.find((x) => x.id === messageId), 'This message')
  if (m.status !== 'pending') throw new Error('This message was already handled')
  const date = localDate(new Date(m.receivedAt))
  const name = prettyPayee(m.payee)
  const base = { amount: m.amount, date, source: 'sms' as const, messageId: m.id }
  const done = setMessageStatus(s, m.id, 'logged')

  switch (d.kind) {
    case 'cash': {
      if (m.type !== 'out') throw new Error('Only money out can be moved to cash')
      const txn = makeTxn({ ...base, type: 'out', categoryId: 'cash-transfer', payee: 'Move to cash', note: d.note, cashKind: 'withdrawal' })
      return { ...done, txns: [...s.txns, txn] }
    }
    case 'expense':
    case 'income': {
      const txn = makeTxn({ ...base, type: m.type, categoryId: d.categoryId, payee: name, note: d.note })
      const key = normalize(prettyPayee(m.payee).replace(/@.*$/, ''))
      const rules = d.remember && /[a-z]/.test(key) && key.length >= MIN_RULE_KEY ? { ...s.rules, [key]: d.categoryId } : s.rules
      return { ...done, rules, txns: [...s.txns, txn] }
    }
    case 'subscription': {
      const sub = must(s.subs.find((x) => x.id === d.subscriptionId), 'This subscription')
      const txn = makeTxn({
        ...base, type: 'out', categoryId: sub.categoryId, payee: sub.name, note: d.note,
        subscriptionId: sub.id, subscriptionPrevNext: sub.next, subscriptionPrevAmount: sub.amount,
      })
      const updated = { ...sub, amount: m.amount, next: addCycle(sub.next, sub.cycle, sub.anchorDay) }
      return { ...done, subs: replaceById(s.subs, updated), txns: [...s.txns, txn] }
    }
    case 'lent': {
      const existing = d.debtId ? must(s.debts.find((x) => x.id === d.debtId), 'This debt') : undefined
      if (!existing && !d.personId && !d.person.trim()) throw new Error('Enter who you lent this to')
      // A debt left unlinked by the schema 7 limit stays unlinked, as it was.
      const link = existing ? null : linkPerson(done, d.person, d.personId)
      const linked = link?.state ?? done
      const person = existing?.person ?? link?.person.name ?? ''
      const debtId = existing?.id ?? newId()
      const txn = makeTxn({ ...base, type: 'out', categoryId: 'lent', payee: `Lent to ${person}`, note: d.note, debtId })
      const event = { kind: 'lent' as const, date, amount: m.amount, txnId: txn.id }
      const debts = existing
        ? replaceById(s.debts, { ...existing, nextAsk: d.askOn || existing.nextAsk, events: [...existing.events, event] })
        : [...s.debts, { id: debtId, person, personId: link?.person.id ?? null, match: name, note: d.note, nextAsk: d.askOn, events: [event] }]
      return { ...linked, debts, txns: [...s.txns, txn] }
    }
    case 'repaid': {
      const debt = must(s.debts.find((x) => x.id === d.debtId), 'This debt')
      const applied = Math.min(m.amount, debtLeft(debt))
      if (applied <= 0) throw new Error(`${debt.person} has nothing left to repay`)
      const txn = makeTxn({ ...base, amount: applied, type: 'in', categoryId: 'repay', payee: `${debt.person} repaid`, note: d.note, debtId: debt.id })
      const extra = m.amount - applied
      const added = extra > 0 ? [makeTxn({ ...base, amount: extra, type: 'in', categoryId: 'gift', payee: debt.person, note: 'More than was owed' })] : []
      const updated = { ...debt, events: [...debt.events, { kind: 'repaid' as const, date, amount: applied, txnId: txn.id }] }
      return { ...done, debts: replaceById(s.debts, updated), txns: [...s.txns, txn, ...added] }
    }
  }
}

export const logBatch = (s: AppState, ids: string[], categoryId: string, note: string) =>
  ids.reduce((state, id) => {
    const message = must(state.messages.find((m) => m.id === id), 'This message')
    if (suggestDecision(state, message).kind === 'cash') throw new Error('Review cash withdrawals individually')
    return logMessage(state, id, { kind: 'expense', categoryId, note, remember: false })
  }, s)

// Entries

export function addManualTxn(s: AppState, t: { type: Direction; amount: number; categoryId: string; payee: string; note: string; date: string }): AppState {
  assertAmount(t.amount)
  return { ...s, txns: [...s.txns, makeTxn({ ...t, source: 'manual' })] }
}

export const cashBalance = (s: AppState) => s.txns.reduce((sum, t) => sum + (t.cashKind === 'withdrawal' || t.cashKind === 'adjustment-in' ? t.amount : t.cashKind === 'spend' || t.cashKind === 'adjustment-out' ? -t.amount : 0), 0)

export function addCashTxn(s: AppState, t: { amount: number; categoryId: string; payee: string; note: string; date: string; kind: 'spend' | 'adjustment-in' | 'adjustment-out' }): AppState {
  assertAmount(t.amount)
  const { kind, ...entry } = t
  return { ...s, txns: [...s.txns, makeTxn({ ...entry, type: kind === 'adjustment-in' ? 'in' : 'out', source: 'manual', cashKind: kind })] }
}

export const updateTxn = (s: AppState, id: string, patch: { categoryId?: string; note?: string }): AppState => ({
  ...s, txns: s.txns.map((t) => (t.id === id ? { ...t, ...patch } : t)),
})

export function linkRefund(s: AppState, refundId: string, purchaseId: string): AppState {
  const refund = must(s.txns.find((t) => t.id === refundId), 'This refund')
  const purchase = must(s.txns.find((t) => t.id === purchaseId), 'This purchase')
  if (refund.type !== 'in' || refund.categoryId !== 'refund' || purchase.type !== 'out' || purchase.categoryId === 'lent' || purchase.cashKind || purchase.sharedExpenseId || purchase.date > refund.date) throw new Error('Choose a valid purchase and refund')
  const already = s.txns.filter((t) => t.refundOf === purchase.id && t.id !== refund.id).reduce((sum, t) => sum + t.amount, 0)
  if (refund.amount > purchase.amount - already) throw new Error('Refunds cannot exceed the purchase')
  return { ...s, txns: replaceById(s.txns, { ...refund, refundOf: purchase.id }) }
}

export function refundCandidates(s: AppState, refund: Txn): Txn[] {
  const key = normalize(refund.payee)
  const refunded = new Map<string, number>()
  for (const t of s.txns) if (t.refundOf && t.id !== refund.id) refunded.set(t.refundOf, (refunded.get(t.refundOf) ?? 0) + t.amount)
  return s.txns.filter((t) => t.type === 'out' && t.categoryId !== 'lent' && !t.cashKind && !t.sharedExpenseId && t.date <= refund.date && t.amount - (refunded.get(t.id) ?? 0) >= refund.amount)
    .sort((a, b) => Number(normalize(b.payee) === key) - Number(normalize(a.payee) === key) || b.date.localeCompare(a.date))
    .slice(0, 5)
}

export const removeTxns = (txns: Txn[], ids: Set<string>) => txns.filter((t) => !ids.has(t.id)).map((t) => {
  if (!t.refundOf || !ids.has(t.refundOf)) return t
  const { refundOf: _refundOf, ...unlinked } = t
  return unlinked
})

/** The expense is the unit: its share entry goes, and a linked message returns to review. */
export function deleteSharedExpense(s: AppState, id: string): AppState {
  const expense = must(s.sharedExpenses.find((x) => x.id === id), 'This shared expense')
  const ids = new Set(s.txns.filter((t) => t.sharedExpenseId === id || t.id === expense.txnId).map((t) => t.id))
  const next: AppState = { ...s, sharedExpenses: s.sharedExpenses.filter((x) => x.id !== id), txns: removeTxns(s.txns, ids) }
  return expense.messageId ? setMessageStatus(next, expense.messageId, 'pending') : next
}

export function deleteTxn(s: AppState, id: string): AppState {
  const target = must(s.txns.find((t) => t.id === id), 'This entry')
  if (target.sharedExpenseId && s.sharedExpenses.some((x) => x.id === target.sharedExpenseId)) return deleteSharedExpense(s, target.sharedExpenseId)
  const group = target.messageId ? s.txns.filter((t) => t.messageId === target.messageId) : [target]
  const ids = new Set(group.map((t) => t.id))
  let next: AppState = { ...s, txns: removeTxns(s.txns, ids) }

  for (const t of group) {
    if (t.debtId) {
      const debt = must(next.debts.find((d) => d.id === t.debtId), 'This debt')
      const events = debt.events.filter((e) => e.txnId !== t.id)
      const updated = { ...debt, events }
      if (t.categoryId === 'lent' && debtLeft(updated) < 0) throw new Error('Delete the repayments for this debt first')
      next = {
        ...next,
        debts: events.some((e) => e.kind === 'lent') ? replaceById(next.debts, updated) : next.debts.filter((d) => d.id !== debt.id),
      }
    }
    if (t.subscriptionId && t.subscriptionPrevNext) {
      const sub = next.subs.find((x) => x.id === t.subscriptionId)
      if (sub && addCycle(t.subscriptionPrevNext, sub.cycle, sub.anchorDay) === sub.next) {
        next = { ...next, subs: replaceById(next.subs, { ...sub, next: t.subscriptionPrevNext, amount: t.subscriptionPrevAmount ?? sub.amount }) }
      }
    }
  }
  return target.messageId ? setMessageStatus(next, target.messageId, 'pending') : next
}

// Subscriptions

export function addSubscription(s: AppState, x: { name: string; amount: number; cycle: Cycle; next: string; categoryId: string; match: string }): AppState {
  assertAmount(x.amount)
  return { ...s, subs: [...s.subs, { ...x, id: newId(), anchorDay: dayOf(x.next), active: true, match: x.match.trim() || x.name }] }
}
const patchSub = (s: AppState, id: string, patch: (x: Subscription) => Subscription): AppState => ({
  ...s, subs: replaceById(s.subs, patch(must(s.subs.find((x) => x.id === id), 'This subscription'))),
})
export const toggleSubscription = (s: AppState, id: string) => patchSub(s, id, (x) => ({ ...x, active: !x.active }))
export const skipSubscription = (s: AppState, id: string) => patchSub(s, id, (x) => ({ ...x, next: addCycle(x.next, x.cycle, x.anchorDay) }))
export const removeSubscription = (s: AppState, id: string): AppState => ({ ...s, subs: s.subs.filter((x) => x.id !== id) })
export function paySubscription(s: AppState, id: string, today = localDate()): AppState {
  const sub = must(s.subs.find((x) => x.id === id), 'This subscription')
  const txn = makeTxn({
    type: 'out', amount: sub.amount, categoryId: sub.categoryId, payee: sub.name, note: '', date: today, source: 'manual',
    subscriptionId: sub.id, subscriptionPrevNext: sub.next, subscriptionPrevAmount: sub.amount,
  })
  return { ...skipSubscription(s, id), txns: [...s.txns, txn] }
}
export type SubscriptionStatus = 'paused' | 'late' | 'today' | 'soon' | 'later'
export function subscriptionStatus(x: Subscription, today = localDate()): SubscriptionStatus {
  if (!x.active) return 'paused'
  const days = diffDays(x.next, today)
  return days < 0 ? 'late' : days === 0 ? 'today' : days <= 7 ? 'soon' : 'later'
}
export const monthlyCost = (x: Subscription) => (x.cycle === 'Yearly' ? Math.round(x.amount / 12) : x.amount)

// Debts

export const debtLent = (d: Debt) => d.events.reduce((sum, e) => sum + (e.kind === 'lent' ? e.amount ?? 0 : 0), 0)
export const debtLeft = (d: Debt) => debtLent(d) - d.events.reduce((sum, e) => sum + (e.kind === 'repaid' ? e.amount ?? 0 : 0), 0)
export const openDebts = (s: AppState) => s.debts.filter((d) => debtLeft(d) > 0).sort((a, b) => a.nextAsk.localeCompare(b.nextAsk))
export const settledDebts = (s: AppState) => s.debts.filter((d) => debtLeft(d) <= 0)

export function addDebt(s: AppState, x: { person: string; personId?: string | null; amount: number; note: string; date: string; askOn: string }): AppState {
  if (!x.personId && !x.person.trim()) throw new Error('Enter who owes you')
  assertAmount(x.amount)
  const { state, person: linked } = linkPerson(s, x.person, x.personId)
  const person = linked.name
  const id = newId()
  const txn = makeTxn({ type: 'out', amount: x.amount, categoryId: 'lent', payee: `Lent to ${person}`, note: x.note, date: x.date, source: 'manual', debtId: id })
  const debt: Debt = { id, person, personId: linked.id, match: person.split(/\s+/)[0] ?? person, note: x.note, nextAsk: x.askOn, events: [{ kind: 'lent', date: x.date, amount: x.amount, txnId: txn.id }] }
  return { ...state, debts: [...s.debts, debt], txns: [...s.txns, txn] }
}
const patchDebt = (s: AppState, id: string, patch: (d: Debt) => Debt): AppState => ({
  ...s, debts: replaceById(s.debts, patch(must(s.debts.find((d) => d.id === id), 'This debt'))),
})
export const markAsked = (s: AppState, id: string, nextAsk: string, today = localDate()) =>
  patchDebt(s, id, (d) => ({ ...d, nextAsk, events: [...d.events, { kind: 'asked', date: today }] }))
export const moveReminder = (s: AppState, id: string, nextAsk: string) => patchDebt(s, id, (d) => ({ ...d, nextAsk }))
export function recordRepayment(s: AppState, id: string, amount: number, today = localDate()): AppState {
  const debt = must(s.debts.find((d) => d.id === id), 'This debt')
  assertAmount(amount)
  if (amount > debtLeft(debt)) throw new Error(`That is more than ${debt.person} owes`)
  const txn = makeTxn({ type: 'in', amount, categoryId: 'repay', payee: `${debt.person} repaid`, note: '', date: today, source: 'manual', debtId: id })
  return { ...patchDebt(s, id, (d) => ({ ...d, events: [...d.events, { kind: 'repaid', date: today, amount, txnId: txn.id }] })), txns: [...s.txns, txn] }
}
export function deleteDebt(s: AppState, id: string): AppState {
  const linked = s.txns.filter((t) => t.debtId === id)
  const messageIds = new Set(linked.flatMap((t) => (t.messageId ? [t.messageId] : [])))
  const ids = new Set(s.txns.filter((t) => t.debtId === id || (t.messageId && messageIds.has(t.messageId))).map((t) => t.id))
  return {
    ...s,
    debts: s.debts.filter((d) => d.id !== id),
    txns: removeTxns(s.txns, ids),
    messages: s.messages.map((m) => (messageIds.has(m.id) ? { ...m, status: 'pending' as const } : m)),
  }
}

// Categories and totals

const SPECIAL: Record<string, Category> = {
  'cash-transfer': { id: 'cash-transfer', name: 'Move to cash', color: '#b4adbd', kind: 'out', budget: 0 },
  'cash-adjustment': { id: 'cash-adjustment', name: 'Cash adjustment', color: '#b4adbd', kind: 'out', budget: 0 },
  lent: { id: 'lent', name: 'Lent to friend', color: '#b4adbd', kind: 'out', budget: 0 },
  repay: { id: 'repay', name: 'Debt repaid', color: '#74dcb9', kind: 'in', budget: 0 },
}
export const categoryOf = (s: AppState, id: string): Category =>
  s.categories.find((c) => c.id === id) ?? SPECIAL[id] ?? { id, name: 'Uncategorised', color: '#b4adbd', kind: 'out', budget: 0 }
export function addCategory(s: AppState, name: string, kind: Direction): AppState {
  const clean = name.trim()
  if (!clean) throw new Error('Enter a category name')
  const color = CUSTOM_COLORS[s.categories.length % CUSTOM_COLORS.length] ?? '#b4adbd'
  return { ...s, categories: [...s.categories, { id: newId(), name: clean, color, kind, budget: 0 }] }
}
export const setBudget = (s: AppState, id: string, budget: number): AppState => ({
  ...s, categories: s.categories.map((c) => (c.id === id ? { ...c, budget } : c)),
})
export const forgetRule = (s: AppState, key: string): AppState => {
  const rules = { ...s.rules }
  delete rules[key]
  return { ...s, rules }
}

/** The spending definition shared by month totals and the calendar: money out, other than lent money and ATM withdrawals. */
export const isSpending = (t: Txn) => t.type === 'out' && t.categoryId !== 'lent' && t.categoryId !== 'settlement-out' && t.cashKind !== 'withdrawal'

/** Spending per local date in a month, with linked refunds taken off the purchase's day. */
export function spendingByDay(s: AppState, month: string): Map<string, number> {
  const byId = new Map(s.txns.map((t) => [t.id, t]))
  const days = new Map<string, number>()
  const add = (date: string, amount: number) => days.set(date, (days.get(date) ?? 0) + amount)
  for (const t of s.txns) {
    if (t.refundOf) {
      const purchase = byId.get(t.refundOf)
      if (purchase && monthOf(purchase.date) === month) add(purchase.date, -t.amount)
      continue
    }
    if (monthOf(t.date) === month && isSpending(t)) add(t.date, t.amount)
  }
  return days
}

const pendingOut = (s: AppState) => pendingMessages(s).filter((m) => m.type === 'out' && suggestDecision(s, m).kind !== 'cash')

/** Pending money out per local date in a month, using the same exclusions as monthTotals. */
export function unloggedByDay(s: AppState, month: string): Map<string, number> {
  const days = new Map<string, number>()
  for (const m of pendingOut(s)) {
    const date = localDate(new Date(m.receivedAt))
    if (monthOf(date) !== month) continue
    days.set(date, (days.get(date) ?? 0) + m.amount)
  }
  return days
}

const totalOf = (days: Map<string, number>) => [...days.values()].reduce((sum, amount) => sum + amount, 0)

export function monthTotals(s: AppState, month: string) {
  let income = 0
  const byId = new Map(s.txns.map((t) => [t.id, t]))
  for (const t of s.txns) {
    if (t.refundOf && byId.has(t.refundOf)) continue
    if (monthOf(t.date) !== month) continue
    if (t.type === 'in' && t.categoryId !== 'repay' && t.categoryId !== 'settlement-in' && t.cashKind !== 'adjustment-in') income += t.amount
  }
  return { income, spent: totalOf(spendingByDay(s, month)), unlogged: totalOf(unloggedByDay(s, month)) }
}
export function categorySpend(s: AppState, categoryId: string, month: string) {
  const purchases = s.txns.filter((t) => t.categoryId === categoryId && isSpending(t) && monthOf(t.date) === month)
  const ids = new Set(purchases.map((t) => t.id))
  return purchases.reduce((sum, t) => sum + t.amount, 0) - s.txns.reduce((sum, t) => sum + (t.refundOf && ids.has(t.refundOf) ? t.amount : 0), 0)
}
