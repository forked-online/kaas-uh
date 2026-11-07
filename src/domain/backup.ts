import { categoryOf } from './ledger'
import type { AppState, Category, Debt, Message, Subscription, Txn } from './types'

export const MAX_BACKUP_BYTES = 50 * 1024 * 1024
const KDF_ITERATIONS = 600_000

export type BackupData = Pick<AppState, 'txns' | 'subs' | 'debts' | 'messages' | 'categories' | 'rules'>

const toB64 = (bytes: Uint8Array) => {
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(out)
}
const fromB64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export async function createBackup(s: AppState, password: string, today: string): Promise<string> {
  const data: BackupData = { txns: s.txns, subs: s.subs, debts: s.debts, messages: s.messages, categories: s.categories, rules: s.rules }
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt, KDF_ITERATIONS)
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(data)))
  return JSON.stringify({ app: 'kaasu', v: 1, created: today, iter: KDF_ITERATIONS, salt: toB64(salt), iv: toB64(iv), data: toB64(new Uint8Array(cipher)) })
}

export async function openBackup(text: string, password: string): Promise<{ created: string; data: BackupData }> {
  if (new Blob([text]).size > MAX_BACKUP_BYTES) throw new Error('This file is larger than 50 MB, so it is not a Kaasu backup.')
  let file: Record<string, unknown>
  try {
    file = JSON.parse(text) as Record<string, unknown>
  } catch {
    throw new Error('This is not a Kaasu backup file.')
  }
  if (file === null || file.app !== 'kaasu') throw new Error('This is not a Kaasu backup file.')
  if (file.v !== 1) throw new Error('This backup came from a newer version. Update the app and try again.')
  const { iter, salt, iv, data, created } = file
  if (typeof iter !== 'number' || !Number.isInteger(iter) || iter < 100_000 || iter > 5_000_000 || typeof salt !== 'string' || typeof iv !== 'string' || typeof data !== 'string' || !isDate(created)) {
    throw new Error('This backup file is damaged.')
  }
  let plain: ArrayBuffer
  try {
    const key = await deriveKey(password, fromB64(salt), iter)
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, key, fromB64(data))
  } catch {
    throw new Error('Wrong password, or the file is damaged.')
  }
  return { created, data: validate(JSON.parse(new TextDecoder().decode(plain))) }
}

const isId = (x: unknown): x is string => typeof x === 'string' && /^[\w-]{1,64}$/.test(x)
const isText = (x: unknown, max = 500): x is string => typeof x === 'string' && x.length <= max
const isOptionalId = (x: unknown) => x === undefined || isId(x)
function isDate(x: unknown): x is string {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false
  return new Date(`${x}T00:00:00Z`).toISOString().slice(0, 10) === x
}
const isAmount = (x: unknown) => Number.isSafeInteger(x) && (x as number) > 0
const isDirection = (x: unknown) => x === 'in' || x === 'out'

const validTxn = (t: Txn) =>
  isId(t.id) && isDirection(t.type) && isAmount(t.amount) && isId(t.categoryId) && isText(t.payee) && isText(t.note) && isDate(t.date) &&
  (t.source === 'sms' || t.source === 'manual') && isOptionalId(t.messageId) && isOptionalId(t.debtId) && isOptionalId(t.subscriptionId) &&
  (t.subscriptionPrevNext === undefined || isDate(t.subscriptionPrevNext)) && (t.subscriptionPrevAmount === undefined || isAmount(t.subscriptionPrevAmount))
const validSub = (x: Subscription) =>
  isId(x.id) && isText(x.name) && isAmount(x.amount) && (x.cycle === 'Monthly' || x.cycle === 'Yearly') && isDate(x.next) &&
  Number.isInteger(x.anchorDay) && x.anchorDay >= 1 && x.anchorDay <= 31 && isId(x.categoryId) && isText(x.match) && typeof x.active === 'boolean'
const validDebt = (d: Debt) =>
  isId(d.id) && isText(d.person) && isText(d.match) && isText(d.note) && isDate(d.nextAsk) && Array.isArray(d.events) &&
  d.events.every((e) => isDate(e.date) && isOptionalId(e.txnId) && (e.kind === 'asked' || ((e.kind === 'lent' || e.kind === 'repaid') && isAmount(e.amount))))
const validMessage = (m: Message) =>
  isId(m.id) && isText(m.nativeId, 64) && isText(m.from, 100) && isText(m.body, 5000) && Number.isSafeInteger(m.receivedAt) && m.receivedAt >= 0 &&
  ['pending', 'logged', 'ignored', 'duplicate'].includes(m.status) && isAmount(m.amount) && isDirection(m.type) &&
  (m.ref === null || isText(m.ref, 64)) && (m.account === null || isText(m.account, 16)) && isText(m.payee)
const validCategory = (c: Category) =>
  isId(c.id) && isText(c.name, 80) && /^#[0-9a-f]{6}$/i.test(c.color) && isDirection(c.kind) && Number.isSafeInteger(c.budget) && c.budget >= 0

function validate(d: unknown): BackupData {
  const fail = (what: string): never => {
    throw new Error(`This backup has invalid data: ${what}`)
  }
  const o = d as BackupData
  if (!o || typeof o !== 'object' || ![o.txns, o.subs, o.debts, o.messages, o.categories].every(Array.isArray)) fail('missing records')
  const check = <T extends { id: string }>(list: T[], valid: (x: T) => boolean, what: string) => {
    const ids = new Set<string>()
    for (const x of list) {
      if (!x || typeof x !== 'object' || !valid(x) || ids.has(x.id)) fail(what)
      ids.add(x.id)
    }
    return ids
  }
  check(o.txns, validTxn, 'entry')
  check(o.subs, validSub, 'subscription')
  const debts = check(o.debts, validDebt, 'debt')
  check(o.messages, validMessage, 'message')
  check(o.categories, validCategory, 'category')
  if (o.txns.some((t) => t.debtId !== undefined && !debts.has(t.debtId))) fail('debt link')
  const rules = Object.fromEntries(Object.entries(o.rules ?? {}).filter(([k, v]) => /^[a-z0-9]{1,80}$/.test(k) && isId(v)))
  return { txns: o.txns, subs: o.subs, debts: o.debts, messages: o.messages, categories: o.categories, rules }
}

export interface MergePlan {
  txns: Txn[]
  subs: Subscription[]
  debts: Debt[]
  messages: Message[]
  categories: Category[]
  relinked: string[]
  conflicts: number
}

export function mergePlan(s: AppState, d: BackupData): MergePlan {
  let conflicts = 0
  const fresh = <T extends { id: string }>(mine: T[], theirs: T[]) => {
    const byId = new Map(mine.map((x) => [x.id, x]))
    return theirs.filter((x) => {
      const local = byId.get(x.id)
      if (local && JSON.stringify(local) !== JSON.stringify(x)) conflicts++
      return !local
    })
  }
  const subs = fresh(s.subs, d.subs)
  const debts = fresh(s.debts, d.debts)
  const categories = fresh(s.categories, d.categories)
  const ids = new Set(s.messages.map((m) => m.id))
  const byRef = new Map(s.messages.flatMap((m) => (m.ref ? [[m.ref, m] as const] : [])))
  const byContent = new Map(s.messages.map((m) => [`${m.receivedAt}:${m.body}`, m]))
  const sameLocal = (m: Message) => (m.ref ? byRef.get(m.ref) : undefined) ?? byContent.get(`${m.receivedAt}:${m.body}`)
  const messages = d.messages.filter((m) => !ids.has(m.id) && !sameLocal(m))

  // A message this phone already has may have entries in the backup. Point them at the local copy.
  const localFor = new Map(d.messages.flatMap((m) => {
    const local = ids.has(m.id) ? undefined : sameLocal(m)
    return local ? [[m.id, local] as const] : []
  }))
  const taken = new Set(s.txns.flatMap((t) => (t.messageId ? [t.messageId] : [])))
  const localDebts = new Map(s.debts.map((x) => [x.id, x]))
  const relinked: Message[] = []
  const txns = fresh(s.txns, d.txns).flatMap((t) => {
    // The phone's version of a debt wins, so entries only the backup knows about would unbalance it.
    const debt = t.debtId ? localDebts.get(t.debtId) : undefined
    if (debt && !debt.events.some((e) => e.txnId === t.id)) {
      conflicts++
      return []
    }
    const local = t.messageId ? localFor.get(t.messageId) : undefined
    if (!local) return [t]
    if (taken.has(local.id) && !relinked.some((m) => m.id === local.id)) return []
    if (!relinked.some((m) => m.id === local.id)) relinked.push(local)
    return [{ ...t, messageId: local.id }]
  })
  return { txns, subs, debts, messages, categories, relinked: relinked.map((m) => m.id), conflicts }
}

export const applyMerge = (s: AppState, p: MergePlan, d: BackupData): AppState => {
  const hasNew = p.txns.length + p.subs.length + p.debts.length + p.messages.length + p.categories.length > 0
  const newRules = Object.keys(d.rules).some((k) => !Object.hasOwn(s.rules, k))
  if (!hasNew && !newRules) return s
  return {
    ...s,
    txns: [...s.txns, ...p.txns],
    subs: [...s.subs, ...p.subs],
    debts: [...s.debts, ...p.debts],
    messages: [...s.messages.map((m) => (p.relinked.includes(m.id) ? { ...m, status: 'logged' as const } : m)), ...p.messages],
    categories: [...s.categories, ...p.categories],
    rules: { ...d.rules, ...s.rules },
  }
}

/** Rescans the last 30 days afterwards, so recent messages newer than the backup come back. */
export const applyReplace = (s: AppState, d: BackupData): AppState => ({
  ...s, ...d, settings: { ...s.settings, lastScanMs: 0 },
})

const csvCell = (value: string | number) => {
  let text = String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export const toCsv = (s: AppState) =>
  [
    ['Date', 'Type', 'Amount', 'Category', 'Payee', 'Note', 'Source'],
    ...[...s.txns]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((t) => [t.date, t.type === 'in' ? 'Money in' : 'Money out', (t.amount / 100).toFixed(2), categoryOf(s, t.categoryId).name, t.payee, t.note, t.source === 'sms' ? 'Message' : 'Manual']),
  ].map((row) => row.map(csvCell).join(',')).join('\r\n')
