import { localDate } from './dates'
import { ingestInbox, pendingMessages, scanSince } from './ledger'
import { coreSender, isLikelyBank, isValidCore, MAX_SENDERS, validSenderList } from './senders'
import type { AppState, InboxMessage, Message, ScanLogEntry, SenderCount, Settings } from './types'

/**
 * What Kaasu may read. Nothing is read unless the status is 'on', or the user has just chosen senders in the setup screen.
 *
 * Off and pause differ on purpose. Pause is a short break: the choices stay, and resuming decides whether to catch up.
 * Off ends reading and withdraws the start point, so turning it back on means choosing again.
 * Android's READ_SMS can't be limited by sender, so these are Kaasu's own limits.
 */
export type SmsStatus = 'off' | 'setup' | 'paused' | 'on'

/** Above this, the review queue never opens by itself and triage is offered instead. Proposed value. */
export const LONG_QUEUE = 5
export const MAX_SCAN_LOG = 50
// ponytail: a capped id list, so re-choosing a very old start date after more deletes than this can re-read the oldest ones. Upgrade: E2's hashed references. See KNOWN-GAPS.md.
export const MAX_FORGOTTEN = 5000

const withSettings = (s: AppState, patch: Partial<Settings>): AppState => ({ ...s, settings: { ...s.settings, ...patch } })

export function smsStatus({ settings: x }: AppState): SmsStatus {
  if (!x.smsEnabled) return 'off'
  if (x.smsStartMs === null || x.approvedSenders.length === 0) return 'setup'
  return x.smsPaused ? 'paused' : 'on'
}

export const pauseSms = (s: AppState) => withSettings(s, { smsPaused: true })
/** Catching up rereads from the last check. Otherwise, whatever arrived during the pause is never read. */
export const resumeSms = (s: AppState, now: number, catchUp: boolean) =>
  withSettings(s, catchUp ? { smsPaused: false } : { smsPaused: false, smsStartMs: now, lastScanMs: now })
export const stopSms = (s: AppState) => withSettings(s, { smsEnabled: false, smsPaused: false, smsStartMs: null })

export const intakeSince = (s: AppState, now: number) => Math.max(s.settings.smsStartMs ?? now, scanSince(s, now))

/** Null means from now on. A date means the start of that local day. */
export function startPoint(date: string | null, now: number): number {
  if (date === null) return now
  const ms = new Date(`${date}T00:00:00`).getTime()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(ms) || localDate(new Date(ms)) !== date) throw new Error('Choose a valid date')
  if (ms > now) throw new Error('Choose a date that has already passed')
  return Math.max(ms, 0)
}

const knownNames = ({ settings: x }: AppState) => new Set([...x.approvedSenders, ...x.declinedSenders, ...x.pendingSenders])

/** Remembers new names, to ask about each one once. */
export function noteSenders(s: AppState, listed: SenderCount[]): AppState {
  const known = knownNames(s)
  const fresh: string[] = []
  for (const { name } of listed) {
    if (known.size >= MAX_SENDERS) break
    if (known.has(name) || !isValidCore(name)) continue
    known.add(name)
    fresh.push(name)
  }
  return fresh.length ? withSettings(s, { pendingSenders: [...s.settings.pendingSenders, ...fresh] }) : s
}

export interface SenderChoice {
  name: string
  count: number
  approved: boolean
  isNew: boolean
  /** A suggestion only. It is never ticked for the user. */
  likely: boolean
}

export function senderChoices(s: AppState, listed: SenderCount[]): SenderChoice[] {
  const { approvedSenders, pendingSenders } = s.settings
  const counts = new Map(listed.filter((x) => isValidCore(x.name)).map((x) => [x.name, x.count]))
  for (const name of knownNames(s)) if (!counts.has(name)) counts.set(name, 0)
  const paidBy = new Set(s.messages.map((m) => coreSender(m.from)))
  const rank = (x: SenderChoice) => (x.approved ? 0 : x.isNew ? 1 : x.likely ? 2 : 3)
  return [...counts]
    .map(([name, count]) => ({
      name, count, approved: approvedSenders.includes(name), isNew: pendingSenders.includes(name), likely: isLikelyBank(name) || paidBy.has(name),
    }))
    .sort((a, b) => rank(a) - rank(b) || b.count - a.count || a.name.localeCompare(b.name))
}

export interface SenderPreview {
  sender: string
  payments: number
  minPaise: number
  maxPaise: number
}
export interface IntakePreview {
  senders: SenderPreview[]
  added: number
  skipped: number
  read: number
}

const senderOf = (m: Message) => coreSender(m.from) ?? m.from

/** A dry run through the real ingest path, so its counts can't differ from what confirming adds. It saves nothing. */
export function previewIntake(s: AppState, inbox: InboxMessage[], now: number): IntakePreview {
  const { state, added, skipped } = ingestInbox(s, inbox, now)
  const bySender = new Map<string, SenderPreview>()
  for (const m of state.messages.slice(s.messages.length)) {
    if (m.status !== 'pending') continue
    const sender = senderOf(m)
    const seen = bySender.get(sender)
    bySender.set(sender, seen
      ? { sender, payments: seen.payments + 1, minPaise: Math.min(seen.minPaise, m.amount), maxPaise: Math.max(seen.maxPaise, m.amount) }
      : { sender, payments: 1, minPaise: m.amount, maxPaise: m.amount })
  }
  return { senders: [...bySender.values()].sort((a, b) => a.sender.localeCompare(b.sender)), added, skipped, read: inbox.length }
}

function appendLog(s: AppState, entry: ScanLogEntry): AppState {
  const log = s.settings.scanLog
  const last = log.at(-1)
  // Skipped messages are never stored, so a 30-second scan keeps rereading them. Don't fill the log with the same line.
  const same = last && entry.kept === 0 && last.kept === 0 && last.read === entry.read && last.skipped === entry.skipped
  return withSettings(s, { scanLog: (same ? [...log.slice(0, -1), entry] : [...log, entry]).slice(-MAX_SCAN_LOG) })
}

export function recordScan(s: AppState, inbox: InboxMessage[], now: number): AppState {
  const { state, skipped } = ingestInbox(s, inbox, now)
  return appendLog(state, { at: now, read: inbox.length, kept: state.messages.length - s.messages.length, skipped })
}

export interface IntakeChoice {
  startMs: number
  approved: string[]
  declined: string[]
}

/** Saves the user's answer and adds the messages they just previewed. */
export function confirmIntake(s: AppState, choice: IntakeChoice, inbox: InboxMessage[], now: number): AppState {
  const { startMs, approved, declined } = choice
  if (!validSenderList(approved)) throw new Error(`Choose 1 to ${MAX_SENDERS} senders`)
  if (!Number.isSafeInteger(startMs) || startMs < 0 || startMs > now) throw new Error('Choose a date that has already passed')
  const answered = new Set([...approved, ...declined])
  const hadConsent = s.settings.smsStartMs !== null
  const saved = recordScan(withSettings(s, {
    smsEnabled: true, smsStartMs: startMs, approvedSenders: approved,
    declinedSenders: declined.filter(isValidCore).slice(0, MAX_SENDERS),
    pendingSenders: s.settings.pendingSenders.filter((name) => !answered.has(name)),
  }), inbox, now)
  // A sender added later: this read only covered that sender, so the others still need their usual scan.
  return hadConsent ? withSettings(saved, { lastScanMs: s.settings.lastScanMs }) : saved
}

// Backlog triage

export const shouldOpenReview = (pending: number) => pending > 0 && pending <= LONG_QUEUE
export const pendingBefore = (s: AppState, ms: number) => pendingMessages(s).filter((m) => m.receivedAt < ms)
export function ignoreBefore(s: AppState, ms: number): AppState {
  const ids = new Set(pendingBefore(s, ms).map((m) => m.id))
  return { ...s, messages: s.messages.map((m) => (ids.has(m.id) ? { ...m, status: 'ignored' as const } : m)) }
}

// Deleting stored messages

export function storedBySender(s: AppState) {
  const groups = new Map<string, { sender: string; count: number; waiting: number }>()
  for (const m of s.messages) {
    const sender = senderOf(m)
    const group = groups.get(sender) ?? { sender, count: 0, waiting: 0 }
    groups.set(sender, { sender, count: group.count + 1, waiting: group.waiting + (m.status === 'pending' ? 1 : 0) })
  }
  return [...groups.values()].sort((a, b) => a.sender.localeCompare(b.sender))
}
export const storedBefore = (s: AppState, ms: number) => s.messages.filter((m) => m.receivedAt < ms)

/**
 * Removes the text and everything read from it, and keeps entries, which hold their own copy of the amount and payee.
 * An entry keeps its messageId: it holds no text, deleteTxn and deleteDebt already cope with a message that's gone, and
 * entries from one message still get deleted together. Those entries can't return to review, because nothing is left to review.
 * Native ids are kept so a rescan can't add the messages back. The oldest are dropped past MAX_FORGOTTEN.
 */
export function deleteStoredMessages(s: AppState, which: { sender: string } | { beforeMs: number }): AppState {
  const goes = 'sender' in which ? (m: Message) => senderOf(m) === which.sender : (m: Message) => m.receivedAt < which.beforeMs
  const gone = s.messages.filter(goes)
  if (gone.length === 0) return s
  return withSettings({ ...s, messages: s.messages.filter((m) => !goes(m)) }, {
    forgottenSmsIds: [...s.settings.forgottenSmsIds, ...gone.map((m) => m.nativeId)].slice(-MAX_FORGOTTEN),
  })
}
