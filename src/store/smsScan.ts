import { intakeSince, knownNames, noteSenders, recordScan, smsStatus } from '../domain/intake'
import { nextScanSince } from '../domain/ledger'
import { coreSender } from '../domain/senders'
import type { AppState, InboxMessage } from '../domain/types'
import type { SmsInboxPlugin } from '../native/smsInbox'

const SCAN_PAGE = 2000

export type SmsReader = Pick<SmsInboxPlugin, 'checkPermissions' | 'listSenders' | 'read'>

/** Oldest first in pages, so a very full inbox can't lose its older messages. */
export async function readApproved(api: SmsReader, sinceMs: number, senders: string[]): Promise<InboxMessage[]> {
  if (senders.length === 0) return []
  const messages = new Map<string, InboxMessage>()
  let since = sinceMs
  for (;;) {
    const { messages: page, more } = await api.read({ sinceMs: since, limit: SCAN_PAGE, senders })
    for (const m of page) messages.set(m.id, m)
    if (!more) break
    const last = page.at(-1)
    // Every match on this page was deleted during the read. Failing keeps the scan mark in place, so the next scan retries.
    if (!last) throw new Error('Messages changed while reading. Try again.')
    since = nextScanSince(since, last.date)
  }
  return [...messages.values()]
}

/** The only code that reads on its own. It asks native for nothing unless the user has chosen what may be read. */
export async function scanInbox(api: SmsReader, current: () => AppState | null, commit: (s: AppState) => void, now: number) {
  const reading = () => {
    const s = current()
    return s && smsStatus(s) === 'on' ? s : null
  }
  const start = reading()
  if (!start) return
  if ((await api.checkPermissions()).sms !== 'granted') return
  const since = intakeSince(start, now)
  const { senders: listed, truncated } = await api.listSenders({ sinceMs: since, known: [...knownNames(start)] })
  const beforeRead = reading()
  if (!beforeRead) return
  const messages = await readApproved(api, since, beforeRead.settings.approvedSenders)
  // The user may have paused or changed senders while this ran. Their latest answer wins.
  const latest = reading()
  if (!latest) return
  const approved = new Set(latest.settings.approvedSenders)
  commit(recordScan(noteSenders(latest, listed, truncated), messages.filter((m) => approved.has(coreSender(m.address) ?? '')), now))
}
