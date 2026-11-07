import { WebPlugin } from '@capacitor/core'
import { coreSender, MAX_KNOWN_SENDERS, MAX_SENDERS, validKnownList, validSenderFilter, validSenderList } from '../domain/senders'
import type { InboxMessage } from '../domain/types'

/** Browser development only. Invented messages stand in for the Android inbox, and the rules follow SmsInboxPlugin.java. */
const HOUR = 3_600_000
const MAX_LIMIT = 5000
const sample = (id: string, address: string, body: string, hoursAgo: number): InboxMessage => ({ id, address, body, date: Date.now() - hoursAgo * HOUR })
const inbox: InboxMessage[] = [
  sample('w1', 'VM-HDFCBK', 'Rs.30.00 debited from a/c XX4821 to murugan.stores@oksbi. UPI Ref 631188100101.', 40),
  sample('w2', 'AD-HDFCBK-S', 'Rs.50.00 debited from a/c XX4821 to raju.teastall@okaxis. UPI Ref 631188100202.', 22),
  sample('w3', 'VM-HDFCBK', 'Your UPI payment of Rs.450 to zomato@axis has failed.', 20),
  sample('w4', 'AX-SBIINB', 'INR 1,500.00 credited to A/c XX4821 from ARUN KUMAR. UPI Ref 631188100404.', 12),
  sample('w5', 'JD-ICICIB', 'Rs 649 spent on card XX9012 at NETFLIX. Ref 912200112233.', 6),
  sample('w6', 'VM-HDFCBK', '123456 is your OTP for a payment of Rs.2,000.', 2),
  sample('w7', 'VM-PIZZAS', 'Rs 199 paid to your invented pizza wallet. Order 4411.', 5),
  sample('w8', '+919800000000', 'I paid Rs 500 to him, invented personal message.', 3),
]
/** What native code was asked, for checking in the browser that nothing is read before consent. */
const calls: { method: string; sinceMs: number; senders?: string[] }[] = []
Object.assign(globalThis, { kaasuInbox: inbox, kaasuSmsCalls: calls })

export class SmsInboxWeb extends WebPlugin {
  private granted = false

  async checkPermissions() { return { sms: this.granted ? ('granted' as const) : ('prompt' as const) } }
  async requestPermissions() { this.granted = true; return this.checkPermissions() }

  async listSenders({ sinceMs, known = [], contains }: { sinceMs: number; known?: string[]; contains?: string }) {
    if (!this.granted) throw new Error('SMS permission was not granted')
    if (!Number.isSafeInteger(sinceMs) || sinceMs < 0) throw new Error('sinceMs must be 0 or more')
    if (!validKnownList(known)) throw new Error(`known must be at most ${MAX_KNOWN_SENDERS} sender names`)
    if (contains !== undefined && !validSenderFilter(contains)) throw new Error('contains must be capital letters or digits')
    calls.push({ method: 'listSenders', sinceMs })
    const answered = new Set(known)
    const counts = new Map<string, number>()
    let newNames = 0
    let truncated = false
    for (const m of [...inbox].sort((a, b) => b.date - a.date)) {
      if (m.date <= sinceMs) continue
      const core = coreSender(m.address)
      if (!core || (contains && !core.includes(contains))) continue
      const count = counts.get(core)
      if (count !== undefined) counts.set(core, count + 1)
      else if (answered.has(core)) counts.set(core, 1)
      else if (newNames < MAX_SENDERS) {
        counts.set(core, 1)
        newNames++
      } else truncated = true
    }
    return { senders: [...counts].map(([name, count]) => ({ name, count })), truncated }
  }

  async read({ sinceMs, limit, senders }: { sinceMs: number; limit: number; senders: string[] }) {
    if (!this.granted) throw new Error('SMS permission was not granted')
    if (!Number.isSafeInteger(sinceMs) || sinceMs < 0 || !Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) throw new Error(`sinceMs must be 0 or more, and limit must be 1 to ${MAX_LIMIT}`)
    if (!validSenderList(senders)) throw new Error(`senders must be 1 to ${MAX_SENDERS} approved sender names`)
    calls.push({ method: 'read', sinceMs, senders })
    const approved = new Set(senders)
    const matches = inbox
      .filter((m) => m.date > sinceMs && approved.has(coreSender(m.address) ?? ''))
      .sort((a, b) => a.date - b.date)
    return { messages: matches.slice(0, limit), more: matches.length >= limit }
  }

  async openAppSettings() {}
}
