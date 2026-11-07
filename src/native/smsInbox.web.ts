import { WebPlugin } from '@capacitor/core'
import type { InboxMessage } from '../domain/types'

/** Browser development only. Sample messages stand in for the Android inbox. */
const HOUR = 3_600_000
const sample = (id: string, address: string, body: string, hoursAgo: number): InboxMessage => ({ id, address, body, date: Date.now() - hoursAgo * HOUR })
const inbox: InboxMessage[] = [
  sample('w1', 'VM-HDFCBK', 'Rs.30.00 debited from a/c XX4821 to murugan.stores@oksbi. UPI Ref 631188100101.', 40),
  sample('w2', 'VM-HDFCBK', 'Rs.50.00 debited from a/c XX4821 to raju.teastall@okaxis. UPI Ref 631188100202.', 22),
  sample('w3', 'VM-HDFCBK', 'Your UPI payment of Rs.450 to zomato@axis has failed.', 20),
  sample('w4', 'AX-SBIINB', 'INR 1,500.00 credited to A/c XX4821 from ARUN KUMAR. UPI Ref 631188100404.', 12),
  sample('w5', 'JD-ICICIB', 'Rs 649 spent on card XX9012 at NETFLIX. Ref 912200112233.', 6),
  sample('w6', 'VM-HDFCBK', '123456 is your OTP for a payment of Rs.2,000.', 2),
]
Object.assign(globalThis, { kaasuInbox: inbox })

export class SmsInboxWeb extends WebPlugin {
  private granted = false
  async checkPermissions() { return { sms: this.granted ? ('granted' as const) : ('prompt' as const) } }
  async requestPermissions() { this.granted = true; return this.checkPermissions() }
  async read({ sinceMs }: { sinceMs: number; limit: number }) { return { messages: inbox.filter((m) => m.date > sinceMs) } }
  async openAppSettings() {}
}
