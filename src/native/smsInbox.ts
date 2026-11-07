import { registerPlugin, type PermissionState } from '@capacitor/core'
import type { InboxMessage, SenderCount } from '../domain/types'

/** Native code filters by sender, so text from anyone else never reaches JavaScript. There is no way to read without a sender list. */
export interface SmsInboxPlugin {
  checkPermissions(): Promise<{ sms: PermissionState }>
  requestPermissions(): Promise<{ sms: PermissionState }>
  /** Names and counts only. It never reads message text. */
  listSenders(options: { sinceMs: number }): Promise<{ senders: SenderCount[]; truncated: boolean }>
  read(options: { sinceMs: number; limit: number; senders: string[] }): Promise<{ messages: InboxMessage[] }>
  openAppSettings(): Promise<void>
}

export const SmsInbox = registerPlugin<SmsInboxPlugin>('SmsInbox', {
  web: import.meta.env.DEV ? () => import('./smsInbox.web').then((m) => new m.SmsInboxWeb()) : undefined,
})
