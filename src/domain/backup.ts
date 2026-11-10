import { categoryOf } from './ledger'
import { MAX_BILLS, MAX_OPEN_BILLS, sameBill } from './bills'
import { isValidCore } from './senders'
import { MAX_PAYEE_ALIASES, validAliases } from './payees'
import { MAX_DISMISSALS } from './subscriptions'
import { isPersonName, isPhone, MAX_PEOPLE } from './people'
import { MAX_EVENTS, MAX_EVENTS_PER_GROUP, MAX_GROUPS, MAX_MEMBERS } from './events'
import { MAX_SHARED_EXPENSES, MAX_SHARES, MAX_WEIGHT, myShare } from './shared'
import { MAX_SETTLEMENTS } from './settlements'
import {
  BACKUP_LIST_NAMES, BACKUP_META_NAMES, COLLECTIONS, isRecord, listFromRows, metaFromRows, migrateRows, MIGRATIONS, schemaVersion, versionRow,
  type BackupListName, type BackupMetaName, type Migration, type Row,
} from './schema'
import type { AppState, Category, Debt, GroupEvent, Group, Message, PayeeAlias, Person, Settlement, SharedExpense, Subscription, SubscriptionDismissal, Txn } from './types'

export const MAX_BACKUP_BYTES = 50 * 1024 * 1024
const KDF_ITERATIONS = 600_000
/** v1 holds schema 1 by definition. v2 records its schema inside the encrypted data, so older ones can be migrated. */
const FILE_VERSION = 2
const NEWER_BACKUP = 'This backup came from a newer version. Update the app and try again.'

export type BackupData = Pick<AppState, BackupListName | BackupMetaName>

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
  const data = { schema: schemaVersion(), ...Object.fromEntries([...BACKUP_LIST_NAMES, ...BACKUP_META_NAMES].map((name) => [name, s[name]])) }
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt, KDF_ITERATIONS)
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(data)))
  return JSON.stringify({ app: 'kaasu', v: FILE_VERSION, created: today, iter: KDF_ITERATIONS, salt: toB64(salt), iv: toB64(iv), data: toB64(new Uint8Array(cipher)) })
}

export async function openBackup(text: string, password: string, migrations: readonly Migration[] = MIGRATIONS): Promise<{ created: string; data: BackupData }> {
  if (new Blob([text]).size > MAX_BACKUP_BYTES) throw new Error('This file is larger than 50 MB, so it is not a Kaasu backup.')
  let file: Record<string, unknown>
  try {
    file = JSON.parse(text) as Record<string, unknown>
  } catch {
    throw new Error('This is not a Kaasu backup file.')
  }
  if (file === null || file.app !== 'kaasu') throw new Error('This is not a Kaasu backup file.')
  const version = file.v
  if (version !== 1 && version !== FILE_VERSION) throw new Error(NEWER_BACKUP)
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
  let payload: unknown
  try {
    payload = JSON.parse(new TextDecoder().decode(plain))
  } catch {
    throw new Error('This backup file is damaged.')
  }
  if (!isRecord(payload)) fail('missing records')
  const schema = version === 1 ? 1 : payload.schema
  if (typeof schema !== 'number' || !Number.isSafeInteger(schema) || schema < 1) fail('schema version')
  const current = schemaVersion(migrations)
  if (schema > current) throw new Error(NEWER_BACKUP)
  return { created, data: validate(schema < current ? upgrade(payload, schema, migrations) : payload) }
}

function fail(what: string): never {
  throw new Error(`This backup has invalid data: ${what}`)
}

function checkCashBalance(txns: readonly Txn[]) {
  let balance = 0
  for (const t of txns) {
    if (t.cashKind === 'withdrawal' || t.cashKind === 'adjustment-in') balance += t.amount
    if (t.cashKind === 'spend' || t.cashKind === 'adjustment-out') balance -= t.amount
    if (!Number.isSafeInteger(balance)) fail('cash balance')
  }
}

/** Every name in an expense exists, and each share entry and expense point at each other with the same amount. */
function checkExpenseLinks(lists: BackupData) {
  const people = new Set(lists.people.map((p) => p.id))
  const events = new Set(lists.events.map((e) => e.id))
  const messages = new Set(lists.messages.map((m) => m.id))
  const txns = new Map(lists.txns.map((t) => [t.id, t]))
  const expenses = new Map(lists.sharedExpenses.map((x) => [x.id, x]))
  const settlements = new Map(lists.settlements.map((x) => [x.id, x]))
  const known = (who: string) => who === 'me' || people.has(who)
  for (const x of lists.sharedExpenses) {
    if (!events.has(x.eventId) || !known(x.paidBy) || !x.shares.every((sh) => known(sh.who))) fail('shared expense link')
    if (x.messageId !== null && !messages.has(x.messageId)) fail('shared expense message')
    const mine = myShare(x)
    const entry = x.txnId === null ? undefined : txns.get(x.txnId)
    if (mine > 0 ? !entry || entry.sharedExpenseId !== x.id || entry.amount !== mine : x.txnId !== null) fail('share entry')
  }
  for (const t of lists.txns) {
    if (t.sharedExpenseId && expenses.get(t.sharedExpenseId)?.txnId !== t.id) fail('share entry')
    if (t.settlementId && settlements.get(t.settlementId)?.txnId !== t.id) fail('settlement entry')
  }
  const groups = new Set(lists.groups.map((g) => g.id))
  for (const x of lists.settlements) {
    if ((!x.groupId && !x.eventId) || (x.groupId !== null && !groups.has(x.groupId)) || (x.eventId !== null && !events.has(x.eventId))) fail('settlement scope')
    if (x.eventId && lists.events.find((e) => e.id === x.eventId)?.groupId !== x.groupId) fail('settlement scope')
    if (!known(x.from) || !known(x.to) || x.from === x.to) fail('settlement people')
    if (x.messageId !== null && !messages.has(x.messageId)) fail('settlement message')
    const txn = x.txnId === null ? undefined : txns.get(x.txnId)
    if (x.from === 'me' ? !txn || txn.settlementId !== x.id || txn.categoryId !== 'settlement-out' || txn.amount !== x.amount
      : x.to === 'me' ? !txn || txn.settlementId !== x.id || txn.categoryId !== 'settlement-in' || txn.amount !== x.amount
        : x.txnId !== null) fail('settlement entry')
  }
}

function checkAliases(aliases: readonly PayeeAlias[]) {
  if (!validAliases(aliases)) fail('payee alias')
}

function checkPayeeTotals(txns: readonly Txn[]) {
  let total = 0
  for (const t of txns) {
    total += t.amount
    if (!Number.isSafeInteger(total)) fail('payee totals')
  }
}

/** Runs an older payload through the same migrations as stored rows. `validate` still checks the result. */
function upgrade(payload: Record<string, unknown>, schema: number, migrations: readonly Migration[]): Record<string, unknown> {
  const rows: Row[] = [versionRow(schema)]
  for (const collection of BACKUP_LIST_NAMES) {
    const list = payload[collection]
    if (list === undefined && COLLECTIONS[collection].since > schema) continue
    if (!Array.isArray(list)) fail('missing records')
    for (const item of list as unknown[]) {
      if (!isRecord(item) || !isId(item.id)) fail(VALIDATORS[collection].what)
      rows.push({ collection, id: item.id, json: JSON.stringify(item) })
    }
  }
  for (const id of BACKUP_META_NAMES) {
    const value = payload[id]
    if (value === undefined || value === null) continue
    if (!isRecord(value)) fail(id)
    rows.push({ collection: 'meta', id, json: JSON.stringify(value) })
  }
  const migrated = migrateRows(rows, migrations)
  return Object.fromEntries([
    ...BACKUP_LIST_NAMES.map((name) => [name, listFromRows(migrated, name)]),
    ...BACKUP_META_NAMES.map((name) => [name, metaFromRows(migrated, name)]),
  ])
}

const isId = (x: unknown): x is string => typeof x === 'string' && /^[\w-]{1,64}$/.test(x)
const isText = (x: unknown, max = 500): x is string => typeof x === 'string' && x.length <= max
const isOptionalId = (x: unknown) => x === undefined || isId(x)
function isDate(x: unknown): x is string {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false
  const date = new Date(`${x}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === x
}
const isAmount = (x: unknown) => Number.isSafeInteger(x) && (x as number) > 0
const isDirection = (x: unknown) => x === 'in' || x === 'out'

const validTxn = (t: Txn) =>
  isId(t.id) && isDirection(t.type) && isAmount(t.amount) && isId(t.categoryId) && isText(t.payee) && isText(t.note) && isDate(t.date) &&
  (t.source === 'sms' || t.source === 'manual') && isOptionalId(t.messageId) && isOptionalId(t.debtId) && isOptionalId(t.subscriptionId) &&
  (t.subscriptionPrevNext === undefined || isDate(t.subscriptionPrevNext)) && (t.subscriptionPrevAmount === undefined || isAmount(t.subscriptionPrevAmount)) && (t.refundOf === null || isOptionalId(t.refundOf)) &&
  (t.sharedExpenseId === undefined || t.sharedExpenseId === null || (isId(t.sharedExpenseId) && t.type === 'out' && !t.cashKind && !t.debtId && !t.subscriptionId)) &&
  (t.settlementId === undefined || t.settlementId === null || (isId(t.settlementId) && !t.cashKind && !t.debtId && !t.subscriptionId)) &&
  (t.cashKind === undefined || t.cashKind === null || (t.cashKind === 'withdrawal' && t.type === 'out' && t.categoryId === 'cash-transfer') || (t.cashKind === 'spend' && t.type === 'out') || (t.cashKind === 'adjustment-in' && t.type === 'in') || (t.cashKind === 'adjustment-out' && t.type === 'out'))
const validSub = (x: Subscription) =>
  isId(x.id) && isText(x.name) && isAmount(x.amount) && (x.cycle === 'Monthly' || x.cycle === 'Yearly') && isDate(x.next) &&
  Number.isInteger(x.anchorDay) && x.anchorDay >= 1 && x.anchorDay <= 31 && isId(x.categoryId) && isText(x.match) && typeof x.active === 'boolean'
const validSubDismissal = (x: SubscriptionDismissal) =>
  isId(x.id) && /^[a-z0-9]{3,80}$/.test(x.key) && isText(x.name) && !!x.name.trim() && isAmount(x.amount) &&
  (x.cycle === 'Monthly' || x.cycle === 'Yearly') && isDate(x.dismissedAt)
const validDebt = (d: Debt) =>
  isId(d.id) && isText(d.person) && (d.personId === null || isOptionalId(d.personId)) && isText(d.match) && isText(d.note) && isDate(d.nextAsk) && Array.isArray(d.events) &&
  d.events.every((e) => isDate(e.date) && isOptionalId(e.txnId) && (e.kind === 'asked' || ((e.kind === 'lent' || e.kind === 'repaid') && isAmount(e.amount))))
/** 'me' is the user everywhere a person can be named, so no person may take that id. */
const validPerson = (p: Person) => isId(p.id) && p.id !== 'me' && isPersonName(p.name) && (p.phone === null || isPhone(p.phone)) && (p.archivedAt === null || isDate(p.archivedAt))
/** Length first, so a huge list is refused before it is walked. */
const isMembers = (x: unknown) => Array.isArray(x) && x.length <= MAX_MEMBERS && x.every(isId) && new Set(x).size === x.length
const validGroup = (g: Group) => isId(g.id) && isPersonName(g.name) && isMembers(g.memberIds) && (g.archivedAt === null || isDate(g.archivedAt))
const validEvent = (e: GroupEvent) =>
  isId(e.id) && (e.groupId === null || isId(e.groupId)) && isPersonName(e.name) && isMembers(e.memberIds) &&
  (e.startDate === null || isDate(e.startDate)) && (e.endDate === null || isDate(e.endDate)) && !(e.startDate && e.endDate && e.endDate < e.startDate) &&
  (e.budget === null || isAmount(e.budget)) && typeof e.simplify === 'boolean' && (e.archivedAt === null || isDate(e.archivedAt))
const isWho = (x: unknown) => x === 'me' || isId(x)
/** Length first, so a huge split is refused before it is walked. Sums are checked with safe integers. */
function validExpense(x: SharedExpense) {
  if (!isId(x.id) || !isId(x.eventId) || !isWho(x.paidBy) || !isAmount(x.total) || !isDate(x.date) || !isText(x.payee) || !isText(x.note)) return false
  if (!['equal', 'exact', 'shares'].includes(x.method) || (x.txnId !== null && !isId(x.txnId)) || (x.messageId !== null && !isId(x.messageId))) return false
  if (!Array.isArray(x.shares) || x.shares.length === 0 || x.shares.length > MAX_SHARES) return false
  const who = new Set<string>()
  let total = 0
  for (const sh of x.shares as unknown[]) {
    if (!isRecord(sh) || !isWho(sh.who) || who.has(sh.who as string) || !Number.isSafeInteger(sh.amount) || (sh.amount as number) < 0) return false
    if (sh.weight !== undefined && !(Number.isSafeInteger(sh.weight) && (sh.weight as number) >= 1 && (sh.weight as number) <= MAX_WEIGHT)) return false
    who.add(sh.who as string)
    total += sh.amount as number
    if (!Number.isSafeInteger(total)) return false
  }
  return total === x.total
}
const validSettlement = (x: Settlement) => isId(x.id) && (x.groupId === null || isId(x.groupId)) && (x.eventId === null || isId(x.eventId)) &&
  isWho(x.from) && isWho(x.to) && x.from !== x.to && isAmount(x.amount) && isDate(x.date) && isText(x.note) &&
  (x.txnId === null || isId(x.txnId)) && (x.messageId === null || isId(x.messageId))
const validMessage = (m: Message) =>
  isId(m.id) && isText(m.nativeId, 64) && isText(m.from, 100) && isText(m.body, 5000) && Number.isSafeInteger(m.receivedAt) && m.receivedAt >= 0 &&
  ['pending', 'logged', 'ignored', 'duplicate'].includes(m.status) && isAmount(m.amount) && isDirection(m.type) &&
  (m.ref === null || isText(m.ref, 64)) && (m.account === null || isText(m.account, 16)) && isText(m.payee)
const validCategory = (c: Category) =>
  isId(c.id) && isText(c.name, 80) && /^#[0-9a-f]{6}$/i.test(c.color) && isDirection(c.kind) && Number.isSafeInteger(c.budget) && c.budget >= 0

const VALIDATORS: { [K in BackupListName]: { what: string; valid: (x: AppState[K][number]) => boolean } } = {
  bills: { what: 'bill', valid: (b) => isId(b.id) && isText(b.nativeId, 64) && !!b.nativeId && typeof b.sender === 'string' && isValidCore(b.sender) && isAmount(b.amount) && (b.dueDate === null || isDate(b.dueDate)) && (b.account === null || (typeof b.account === 'string' && /^\d{3,4}$/.test(b.account))) && ['pending-confirm', 'active', 'paid', 'dismissed'].includes(b.status) && Number.isSafeInteger(b.receivedAt) && b.receivedAt >= 0 && Number.isSafeInteger(b.updatedAt) && b.updatedAt >= 0 },
  txns: { what: 'entry', valid: validTxn },
  payeeAliases: { what: 'payee alias', valid: (x) => isId(x.id) && isText(x.name) && !!x.name.trim() && x.name.trim().toLowerCase() !== 'unknown payee' && isText(x.alias) && !!x.alias.trim() && x.alias.trim().toLowerCase() !== 'unknown payee' && x.name !== x.alias },
  subs: { what: 'subscription', valid: validSub },
  subDismissals: { what: 'subscription suggestion', valid: validSubDismissal },
  debts: { what: 'debt', valid: validDebt },
  people: { what: 'person', valid: validPerson },
  groups: { what: 'group', valid: validGroup },
  events: { what: 'event', valid: validEvent },
  sharedExpenses: { what: 'shared expense', valid: validExpense },
  settlements: { what: 'settlement', valid: validSettlement },
  messages: { what: 'message', valid: validMessage },
  categories: { what: 'category', valid: validCategory },
}
const META_READERS: { [K in BackupMetaName]: (raw: Record<string, unknown>) => AppState[K] } = {
  rules: (raw) => Object.fromEntries(Object.entries(raw).filter(([k, v]) => /^[a-z0-9]{1,80}$/.test(k) && isId(v))) as Record<string, string>,
}

function validate(o: Record<string, unknown>): BackupData {
  if (!BACKUP_LIST_NAMES.every((name) => Array.isArray(o[name]))) fail('missing records')
  const lists = o as unknown as BackupData
  if (lists.bills.length > MAX_BILLS) fail('too many bills')
  if (lists.subDismissals.length > MAX_DISMISSALS) fail('too many subscription suggestions')
  if (lists.people.length > MAX_PEOPLE) fail('too many people')
  if (lists.groups.length > MAX_GROUPS) fail('too many groups')
  if (lists.events.length > MAX_EVENTS) fail('too many events')
  if (lists.sharedExpenses.length > MAX_SHARED_EXPENSES) fail('too many shared expenses')
  if (lists.settlements.length > MAX_SETTLEMENTS) fail('too many settlements')
  for (const name of BACKUP_LIST_NAMES) {
    const { what, valid } = VALIDATORS[name]
    const ids = new Set<string>()
    for (const x of lists[name] as { id: string }[]) {
      if (!isRecord(x) || !(valid as (x: unknown) => boolean)(x) || ids.has(x.id)) fail(what)
      ids.add(x.id)
    }
  }
  const debts = new Set(lists.debts.map((d) => d.id))
  const people = new Set(lists.people.map((p) => p.id))
  if (lists.debts.some((d) => typeof d.personId === 'string' && !people.has(d.personId))) fail('person link')
  if ([...lists.groups, ...lists.events].some((x) => x.memberIds.some((id) => !people.has(id)))) fail('member link')
  const perGroup = new Map(lists.groups.map((g) => [g.id, 0]))
  for (const e of lists.events) {
    if (e.groupId === null) continue
    const count = perGroup.get(e.groupId)
    if (count === undefined) fail('group link')
    if (count >= MAX_EVENTS_PER_GROUP) fail('too many events in a group')
    perGroup.set(e.groupId, count + 1)
  }
  checkExpenseLinks(lists)
  checkAliases(lists.payeeAliases)
  if (lists.txns.some((t) => t.debtId !== undefined && !debts.has(t.debtId))) fail('debt link')
  const purchases = new Map(lists.txns.map((t) => [t.id, t]))
  checkCashBalance(lists.txns)
  checkPayeeTotals(lists.txns)
  const refunded = new Map<string, number>()
  for (const t of lists.txns) {
    if (!t.refundOf) continue
    const purchase = purchases.get(t.refundOf)
    if (!purchase || t.type !== 'in' || t.categoryId !== 'refund' || purchase.type !== 'out' || purchase.categoryId === 'lent' || purchase.cashKind || purchase.sharedExpenseId || purchase.date > t.date) fail('refund link')
    const total = (refunded.get(purchase.id) ?? 0) + t.amount
    if (!Number.isSafeInteger(total) || total > purchase.amount) fail('refund amount')
    refunded.set(purchase.id, total)
  }
  return Object.fromEntries([
    ...BACKUP_LIST_NAMES.map((name) => [name, lists[name]]),
    ...BACKUP_META_NAMES.map((name) => {
      const raw = o[name] ?? {}
      if (!isRecord(raw)) fail(name)
      return [name, META_READERS[name](raw)]
    }),
  ]) as unknown as BackupData
}

export const MAX_SHOWN_DIFFERENCES = 200

/** A record both sides have, saying different things. `key` is what applyMerge takes to use the backup's version. */
export interface Difference {
  key: string
  collection: BackupListName
  id: string
  phone: string
  backup: string
}
/** A backup record the merge leaves out, because adding it would break the data. */
export interface Skipped {
  collection: BackupListName
  id: string
  label: string
  reason: string
}

export type MergePlan = Pick<AppState, BackupListName> & {
  relinked: string[]
  /** Every difference and skipped record, including those past the shown lists' caps. */
  conflicts: number
  differences: Difference[]
  skipped: Skipped[]
}

const rupees = (paise: number) => `₹${(paise / 100).toFixed(2)}`
const LABELS: { [K in BackupListName]: (x: AppState[K][number]) => string } = {
  txns: (t) => [t.date, `${t.type === 'in' ? '+' : '−'}${rupees(t.amount)}`, t.payee, t.note].filter(Boolean).join(' · '),
  subs: (x) => `${x.name} · ${rupees(x.amount)} ${x.cycle} · next ${x.next}${x.active ? '' : ' · stopped'}`,
  subDismissals: (x) => `${x.name} · ${rupees(x.amount)} ${x.cycle}`,
  people: (p) => [p.name, p.phone, p.archivedAt ? `archived ${p.archivedAt}` : ''].filter(Boolean).join(' · '),
  debts: (x) => [x.person, x.note, `${x.events.length} events`, `ask ${x.nextAsk}`].filter(Boolean).join(' · '),
  messages: (m) => `${m.from} · ${rupees(m.amount)} · ${m.status}`,
  categories: (c) => `${c.name} · ${c.kind === 'in' ? 'money in' : 'money out'}${c.budget ? ` · budget ${rupees(c.budget)}` : ''}`,
  payeeAliases: (a) => `${a.alias} → ${a.name}`,
  groups: (g) => [g.name, `${g.memberIds.length} members`, g.archivedAt ? `archived ${g.archivedAt}` : ''].filter(Boolean).join(' · '),
  sharedExpenses: (x) => [x.date, rupees(x.total), x.payee, `paid by ${x.paidBy === 'me' ? 'you' : 'a member'}`, `${x.shares.length} sharing`, x.shares.some((sh) => sh.who === 'me') ? `your share ${rupees(myShare(x))}` : ''].filter(Boolean).join(' · '),
  settlements: (x) => [x.date, rupees(x.amount), x.from === 'me' ? 'you paid' : 'paid', x.to === 'me' ? 'you received' : 'settled'].join(' · '),
  events: (e) => [e.name, e.startDate && e.endDate ? `${e.startDate} to ${e.endDate}` : e.startDate ?? e.endDate, `${e.memberIds.length} members`, e.budget ? `budget ${rupees(e.budget)}` : '', e.archivedAt ? `archived ${e.archivedAt}` : ''].filter(Boolean).join(' · '),
  bills: (b) => `${b.sender} · ${rupees(b.amount)}${b.dueDate ? ` · due ${b.dueDate}` : ''} · ${b.status}`,
}
const labelOf = <K extends BackupListName>(collection: K, x: AppState[K][number]) => (LABELS[collection] as (x: AppState[K][number]) => string)(x).slice(0, 300)

export function mergePlan(s: AppState, d: BackupData): MergePlan {
  let conflicts = 0
  const differences: Difference[] = []
  const skipped: Skipped[] = []
  const skip = <K extends BackupListName>(collection: K, x: AppState[K][number], reason: string) => {
    conflicts++
    if (skipped.length < MAX_SHOWN_DIFFERENCES) skipped.push({ collection, id: x.id, label: labelOf(collection, x), reason })
  }
  const fresh = <K extends BackupListName>(collection: K, mine: AppState[K], theirs: AppState[K]): AppState[K] => {
    const byId = new Map<string, AppState[K][number]>(mine.map((x) => [x.id, x]))
    return (theirs as AppState[K][number][]).filter((x) => {
      const local = byId.get(x.id)
      if (local && JSON.stringify(local) !== JSON.stringify(x)) {
        conflicts++
        if (differences.length < MAX_SHOWN_DIFFERENCES) differences.push({ key: `${collection}/${x.id}`, collection, id: x.id, phone: labelOf(collection, local), backup: labelOf(collection, x) })
      }
      return !local
    }) as AppState[K]
  }
  // Entries and messages need their own rules below. Everything else only adds what's missing.
  const added: Record<string, { id: string }[]> = Object.fromEntries(
    BACKUP_LIST_NAMES.filter((name) => name !== 'txns' && name !== 'messages' && name !== 'payeeAliases' && name !== 'bills' && name !== 'subDismissals' && name !== 'people' && name !== 'groups' && name !== 'events' && name !== 'sharedExpenses' && name !== 'settlements').map((name) => [name, fresh(name, s[name], d[name])]),
  )
  const bills: AppState['bills'] = []
  let openCount = s.bills.filter((b) => b.status === 'active' || b.status === 'pending-confirm').length
  for (const b of fresh('bills', s.bills, d.bills)) {
    const open = b.status === 'active' || b.status === 'pending-confirm'
    const reason = s.bills.length + bills.length >= MAX_BILLS ? 'Too many bills' : open && openCount >= MAX_OPEN_BILLS ? 'Too many open bills' : [...s.bills, ...bills].some((existing) => sameBill(existing, b)) ? 'This phone already has this bill' : null
    if (reason) {
      skip('bills', b, reason)
      continue
    }
    bills.push(b)
    if (open) openCount++
  }
  added.bills = bills
  const parents = new Map(s.payeeAliases.map((a) => [a.alias, a.name]))
  const aliases: PayeeAlias[] = []
  for (const a of fresh('payeeAliases', s.payeeAliases, d.payeeAliases)) {
    let current: string | undefined = a.name
    const seen = new Set<string>()
    while (current !== undefined && current !== a.alias && !seen.has(current)) {
      seen.add(current)
      current = parents.get(current)
    }
    const reason = parents.size >= MAX_PAYEE_ALIASES ? 'Too many payee names' : parents.has(a.alias) ? 'That name already belongs to another payee' : current !== undefined ? 'It would make the payee names loop' : null
    if (reason) {
      skip('payeeAliases', a, reason)
      continue
    }
    parents.set(a.alias, a.name)
    aliases.push(a)
  }
  added.payeeAliases = aliases
  // One dismissal per payee, and never more than validate accepts, so the merged state stays backupable.
  const dismissalKeys = new Set(s.subDismissals.map((x) => x.key))
  const dismissals: AppState['subDismissals'] = []
  for (const item of fresh('subDismissals', s.subDismissals, d.subDismissals)) {
    const reason = dismissalKeys.has(item.key) ? 'This phone already hides this suggestion' : s.subDismissals.length + dismissals.length >= MAX_DISMISSALS ? 'Too many hidden suggestions' : null
    if (reason) {
      skip('subDismissals', item, reason)
      continue
    }
    dismissalKeys.add(item.key)
    dismissals.push(item)
  }
  added.subDismissals = dismissals
  // Never more people than validate accepts. A debt whose person was left out keeps its money, without the link.
  const people: Person[] = []
  for (const p of fresh('people', s.people, d.people)) {
    if (s.people.length + people.length >= MAX_PEOPLE) skip('people', p, 'Too many people')
    else people.push(p)
  }
  added.people = people
  const knownPeople = new Set([...s.people, ...people].map((p) => p.id))
  added.debts = (added.debts as Debt[]).map((x) => {
    if (x.personId === null || x.personId === undefined || knownPeople.has(x.personId)) return x
    skip('debts', x, 'Added without its person, who was left out')
    return { ...x, personId: null }
  })
  // Members left out of the merge are dropped from the record, which is listed. An event whose group is left out stands alone.
  const lostMembers = (x: { memberIds: string[] }) => {
    const lost = x.memberIds.filter((id) => !knownPeople.has(id)).length
    return lost ? `Added without ${lost} ${lost === 1 ? 'person who was' : 'people who were'} left out` : null
  }
  const known = <T extends { memberIds: string[] }>(x: T): T => ({ ...x, memberIds: x.memberIds.filter((id) => knownPeople.has(id)) })
  const groups: Group[] = []
  for (const g of fresh('groups', s.groups, d.groups)) {
    if (s.groups.length + groups.length >= MAX_GROUPS) skip('groups', g, 'Too many groups')
    else {
      const lost = lostMembers(g)
      if (lost) skip('groups', g, lost)
      groups.push(lost ? known(g) : g)
    }
  }
  added.groups = groups
  const perGroup = new Map([...s.groups, ...groups].map((g) => [g.id, 0]))
  for (const e of s.events) if (e.groupId !== null) perGroup.set(e.groupId, (perGroup.get(e.groupId) ?? 0) + 1)
  const events: GroupEvent[] = []
  for (const theirs of fresh('events', s.events, d.events)) {
    if (s.events.length + events.length >= MAX_EVENTS) {
      skip('events', theirs, 'Too many events')
      continue
    }
    const lost = lostMembers(theirs)
    if (lost) skip('events', theirs, lost)
    let e = lost ? known(theirs) : theirs
    const count = e.groupId === null ? undefined : perGroup.get(e.groupId)
    if (e.groupId !== null && (count === undefined || count >= MAX_EVENTS_PER_GROUP)) {
      skip('events', e, count === undefined ? 'Added on its own, because its group was left out' : 'Added on its own, because its group is full')
      e = { ...e, groupId: null }
    } else if (e.groupId !== null) perGroup.set(e.groupId, (count ?? 0) + 1)
    events.push(e)
  }
  added.events = events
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
  let txns = fresh('txns', s.txns, d.txns).flatMap((t) => {
    // The phone's version of a debt wins, so entries only the backup knows about would unbalance it.
    const debt = t.debtId ? localDebts.get(t.debtId) : undefined
    if (debt && !debt.events.some((e) => e.txnId === t.id)) {
      skip('txns', t, `Belongs to ${debt.person}'s debt, which differs on this phone`)
      return []
    }
    const local = t.messageId ? localFor.get(t.messageId) : undefined
    if (!local) return [t]
    if (taken.has(local.id) && !relinked.some((m) => m.id === local.id)) return []
    if (!relinked.some((m) => m.id === local.id)) relinked.push(local)
    return [{ ...t, messageId: local.id }]
  })
  const purchases = new Map([...s.txns, ...txns].map((t) => [t.id, t]))
  const refunded = new Map<string, number>()
  for (const t of s.txns) if (t.refundOf) refunded.set(t.refundOf, (refunded.get(t.refundOf) ?? 0) + t.amount)
  txns = txns.map((t) => {
    if (!t.refundOf) return t
    const purchase = purchases.get(t.refundOf)
    const total = (refunded.get(t.refundOf) ?? 0) + t.amount
    if (purchase && purchase.type === 'out' && purchase.categoryId !== 'lent' && !purchase.cashKind && !purchase.sharedExpenseId && t.type === 'in' && t.categoryId === 'refund' && purchase.date <= t.date && Number.isSafeInteger(total) && total <= purchase.amount) {
      refunded.set(t.refundOf, total)
      return t
    }
    skip('txns', t, 'Added without its refund link, which would refund more than was paid')
    const { refundOf: _refundOf, ...unlinked } = t
    return unlinked
  })
  // An expense comes with its event, people and share entry, or not at all, so money is never lost or counted twice.
  const eventIds = new Set([...s.events, ...events].map((e) => e.id))
  const localExpenses = new Map(s.sharedExpenses.map((x) => [x.id, x]))
  const finalTxns = new Map([...s.txns, ...txns].map((t) => [t.id, t]))
  const dropTxns = new Set<string>()
  const messageIds = new Set([...ids, ...messages.map((m) => m.id)])
  const sharedExpenses: SharedExpense[] = []
  for (const x of fresh('sharedExpenses', s.sharedExpenses, d.sharedExpenses)) {
    const messageId = x.messageId ? localFor.get(x.messageId)?.id ?? x.messageId : null
    const candidate = messageId === x.messageId ? x : { ...x, messageId }
    const entry = candidate.txnId === null ? undefined : finalTxns.get(candidate.txnId)
    const messageKnown = candidate.messageId === null || messageIds.has(candidate.messageId)
    const reason = s.sharedExpenses.length + sharedExpenses.length >= MAX_SHARED_EXPENSES ? 'Too many shared expenses'
      : !eventIds.has(candidate.eventId) ? 'Left out, because its event was left out'
      : ![candidate.paidBy, ...candidate.shares.map((sh) => sh.who)].every((who) => who === 'me' || knownPeople.has(who)) ? 'Left out, because someone in it was left out'
      : !messageKnown ? 'Left out, because its message was left out'
      : candidate.txnId !== null && (!entry || entry.sharedExpenseId !== candidate.id || entry.amount !== myShare(candidate)) ? 'Left out, because its share entry was left out'
      : null
    if (reason) {
      skip('sharedExpenses', candidate, reason)
      if (candidate.txnId !== null) dropTxns.add(candidate.txnId)
      continue
    }
    sharedExpenses.push(candidate)
  }
  added.sharedExpenses = sharedExpenses
  const addedExpenses = new Map(sharedExpenses.map((x) => [x.id, x]))
  txns = txns.filter((t) => {
    if (!t.sharedExpenseId) return true
    const local = localExpenses.get(t.sharedExpenseId)
    const reason = dropTxns.has(t.id) ? 'Left out with its shared expense'
      : local ? (local.txnId === t.id ? null : 'Belongs to a shared expense that differs on this phone')
      : addedExpenses.get(t.sharedExpenseId)?.txnId === t.id ? null : 'Left out with its shared expense'
    if (reason) skip('txns', t, reason)
    return !reason
  })
  const finalGroups = new Set([...s.groups, ...groups].map((g) => g.id))
  const finalEvents = new Map([...s.events, ...events].map((e) => [e.id, e]))
  const localSettlements = new Map(s.settlements.map((x) => [x.id, x]))
  const finalTxnIds = new Map([...s.txns, ...txns].map((t) => [t.id, t]))
  const settlements: Settlement[] = []
  const dropSettlementTxns = new Set<string>()
  for (const x of fresh('settlements', s.settlements, d.settlements)) {
    const messageId = x.messageId ? localFor.get(x.messageId)?.id ?? x.messageId : null
    const candidate = messageId === x.messageId ? x : { ...x, messageId }
    const txn = candidate.txnId === null ? undefined : finalTxnIds.get(candidate.txnId)
    const messageKnown = candidate.messageId === null || messageIds.has(candidate.messageId)
    const reason = s.settlements.length + settlements.length >= MAX_SETTLEMENTS ? 'Too many settlements'
      : (candidate.groupId !== null && !finalGroups.has(candidate.groupId)) ? 'Left out, because its group was left out'
      : (candidate.eventId !== null && !finalEvents.has(candidate.eventId)) ? 'Left out, because its event was left out'
      : (candidate.eventId !== null && finalEvents.get(candidate.eventId)?.groupId !== candidate.groupId) ? 'Left out, because its event and group do not match'
      : ![candidate.from, candidate.to].every((who) => who === 'me' || knownPeople.has(who)) ? 'Left out, because someone in it was left out'
      : !messageKnown ? 'Left out, because its message was left out'
      : candidate.txnId !== null && (!txn || txn.settlementId !== candidate.id || txn.amount !== candidate.amount) ? 'Left out, because its ledger entry was left out'
      : null
    if (reason) {
      skip('settlements', candidate, reason)
      if (candidate.txnId) dropSettlementTxns.add(candidate.txnId)
      continue
    }
    settlements.push(candidate)
  }
  added.settlements = settlements
  const addedSettlements = new Map(settlements.map((x) => [x.id, x]))
  txns = txns.filter((t) => {
    if (!t.settlementId) return true
    const local = localSettlements.get(t.settlementId)
    const reason = dropSettlementTxns.has(t.id) ? 'Left out with its settlement'
      : local ? (local.txnId === t.id ? null : 'Belongs to a settlement that differs on this phone')
      : addedSettlements.get(t.settlementId)?.txnId === t.id ? null : 'Left out with its settlement'
    if (reason) skip('txns', t, reason)
    return !reason
  })
  checkCashBalance([...s.txns, ...txns])
  checkPayeeTotals([...s.txns, ...txns])
  return { ...added, txns, messages, relinked: relinked.map((m) => m.id), conflicts, differences, skipped } as unknown as MergePlan
}

/**
 * The phone wins every difference, except the keys in `useBackup`, which take the backup's version in place.
 * Those choices are checked like a backup, so one that breaks a link or a balance throws and changes nothing.
 */
export const applyMerge = (s: AppState, p: MergePlan, d: BackupData, useBackup: readonly string[] = []): AppState => {
  const chosen = new Set(p.differences.map((x) => x.key).filter((key) => useBackup.includes(key)))
  const hasNew = BACKUP_LIST_NAMES.some((name) => p[name].length > 0)
  const hasNewMeta = BACKUP_META_NAMES.some((name) => Object.keys(d[name]).some((k) => !Object.hasOwn(s[name], k)))
  if (!hasNew && !hasNewMeta && chosen.size === 0) return s
  const theirs = (name: BackupListName, x: { id: string }) => (chosen.has(`${name}/${x.id}`) ? (d[name] as { id: string }[]).find((y) => y.id === x.id) ?? x : x)
  const merged: AppState = {
    ...s,
    ...Object.fromEntries(BACKUP_LIST_NAMES.map((name) => [name, [...(s[name] as { id: string }[]).map((x) => theirs(name, x)), ...p[name]]])),
    // The phone wins on any key both sides have.
    ...Object.fromEntries(BACKUP_META_NAMES.map((name) => [name, { ...d[name], ...s[name] }])),
  }
  merged.messages = [...merged.messages.slice(0, s.messages.length).map((m) => (p.relinked.includes(m.id) ? { ...m, status: 'logged' as const } : m)), ...p.messages]
  if (chosen.size > 0) {
    try {
      validate(Object.fromEntries([...BACKUP_LIST_NAMES, ...BACKUP_META_NAMES].map((name) => [name, merged[name]])))
    } catch (cause) {
      throw new Error(`Using the backup's version of those records would break your data, so nothing was merged. ${cause instanceof Error ? cause.message : ''}`.trim())
    }
  }
  return merged
}

/**
 * The next scan looks back 30 days, so recent messages newer than the backup come back. It still only reads approved
 * senders from the chosen start point, and reads nothing on a phone with no consent, because settings aren't replaced.
 */
export const applyReplace = (s: AppState, d: BackupData): AppState => {
  checkCashBalance(d.txns)
  return { ...s, ...d, settings: { ...s.settings, lastScanMs: 0 } }
}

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
