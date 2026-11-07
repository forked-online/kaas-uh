import { diffDays, localDate } from './dates'
import { coreSender, isValidCore, MAX_SENDERS } from './senders'
import type { AppState, Bill, InboxMessage, Message, Txn } from './types'
import type { ParsedSms } from './parser'

export const MAX_BILLS = 1000
export const MAX_OPEN_BILLS = 500
const WEEK = 7 * 86_400_000

export const sameBill = (a: Bill, b: Pick<Bill, 'nativeId' | 'sender' | 'account' | 'dueDate' | 'amount' | 'receivedAt'>) =>
  a.nativeId === b.nativeId || (a.sender === b.sender && a.account === b.account && (b.dueDate !== null
    ? a.dueDate === b.dueDate
    : a.dueDate === null && a.amount === b.amount && Math.abs(a.receivedAt - b.receivedAt) <= WEEK))

export function ingestBill(s: AppState, item: InboxMessage, parsed: Extract<ParsedSms, { kind: 'bill' }>, amount: number): Bill[] {
  const sender = coreSender(item.address)
  if (!sender || !isValidCore(sender) || s.settings.billDeclinedSenders.includes(sender) || !Number.isSafeInteger(item.date) || item.date < 0 || !item.id || item.id.length > 64) return s.bills
  if (s.bills.some((b) => b.nativeId === item.id)) return s.bills
  const same = s.bills.find((b) => sameBill(b, { nativeId: item.id, sender, account: parsed.account, dueDate: parsed.dueDate, amount, receivedAt: item.date }))
  if (same) {
    if (same.status === 'dismissed' || same.status === 'paid' || item.date <= same.receivedAt) return s.bills
    return s.bills.map((b) => b.id === same.id ? { ...b, nativeId: item.id, amount, receivedAt: item.date, updatedAt: item.date } : b)
  }
  if (s.bills.filter((b) => b.status === 'active' || b.status === 'pending-confirm').length >= MAX_OPEN_BILLS) return s.bills
  const history = s.bills.filter((b) => b.status === 'paid' || b.status === 'dismissed').sort((a, b) => b.updatedAt - a.updatedAt)
  const open = s.bills.filter((b) => b.status === 'active' || b.status === 'pending-confirm')
  const bill: Bill = { id: crypto.randomUUID(), nativeId: item.id, sender, amount, dueDate: parsed.dueDate, account: parsed.account,
    status: s.settings.billTrustedSenders.includes(sender) ? 'active' : 'pending-confirm', receivedAt: item.date, updatedAt: item.date }
  return [...open, ...history.slice(0, MAX_BILLS - open.length - 1), bill]
}

export function answerBillSender(s: AppState, sender: string, accept: boolean, now: number): AppState {
  if (!s.bills.some((b) => b.sender === sender && b.status === 'pending-confirm')) throw new Error('This sender no longer needs confirmation')
  const key = accept ? 'billTrustedSenders' : 'billDeclinedSenders'
  if (!s.settings[key].includes(sender) && s.settings[key].length >= MAX_SENDERS) throw new Error('Too many bill sender choices')
  return { ...s, settings: { ...s.settings, [key]: [...s.settings[key], sender] }, bills: s.bills.map((b) => b.sender === sender && b.status === 'pending-confirm'
    ? { ...b, status: accept ? 'active' : 'dismissed', updatedAt: now } : b) }
}

export function setBillStatus(s: AppState, id: string, status: 'paid' | 'dismissed', now: number): AppState {
  const bill = s.bills.find((b) => b.id === id)
  if (!bill || bill.status !== 'active') throw new Error('This bill is not active')
  return { ...s, bills: s.bills.map((b) => b.id === id ? { ...b, status, updatedAt: now } : b) }
}

const inPaymentWindow = (bill: Bill, date: string) => {
  const days = diffDays(date, bill.dueDate ?? localDate(new Date(bill.receivedAt)))
  return bill.dueDate === null ? days >= 0 && days <= 45 : Math.abs(days) <= 7
}

export function billCandidates(s: AppState, m: Message): Bill[] {
  if (m.type !== 'out') return []
  const sender = coreSender(m.from)
  const date = localDate(new Date(m.receivedAt))
  return s.bills.filter((b) => b.status === 'active' && inPaymentWindow(b, date) && (
    (!!sender && sender === b.sender && !!m.account && m.account === b.account) ||
    b.amount === m.amount
  ))
}

export function billPaymentCandidates(s: AppState, bill: Bill, messages = new Map(s.messages.map((m) => [m.id, m]))): Txn[] {
  if (bill.status !== 'active') return []
  return s.txns.filter((t) => {
    if (t.type !== 'out' || !inPaymentWindow(bill, t.date)) return false
    const message = t.messageId ? messages.get(t.messageId) : undefined
    return (!!message && !!message.account && message.account === bill.account && coreSender(message.from) === bill.sender) ||
      t.amount === bill.amount
  })
}
