import { registerPlugin, type PermissionState } from '@capacitor/core'
import type { InboxMessage, SenderCount } from '../domain/types'

/** Native code filters by sender, so text from anyone else never reaches JavaScript. There is no way to read without a sender list. */
export interface SmsInboxPlugin {
  checkPermissions(): Promise<{ sms: PermissionState }>
  requestPermissions(): Promise<{ sms: PermissionState }>
  /**
   * Names and counts only. It never reads message text. Newest senders come first, and past the cap `truncated` is true,
   * so a bank may be missing. `known` names don't use up the cap. `contains` lists only names containing it, which is
   * how a bank that rarely sends can still be found.
   */
  listSenders(options: { sinceMs: number; known?: string[]; contains?: string }): Promise<{ senders: SenderCount[]; truncated: boolean }>
  /** `more` means this page reached the limit in matches. It can hold fewer messages if some were deleted during the read. */
  read(options: { sinceMs: number; limit: number; senders: string[] }): Promise<{ messages: InboxMessage[]; more: boolean }>
  openAppSettings(): Promise<void>
}

export const SmsInbox = registerPlugin<SmsInboxPlugin>('SmsInbox', {
  web: import.meta.env.DEV ? () => import('./smsInbox.web').then((m) => new m.SmsInboxWeb()) : undefined,
})
