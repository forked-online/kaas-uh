import { registerPlugin, type PermissionState } from '@capacitor/core'
import type { InboxMessage } from '../domain/types'

interface SmsInboxPlugin {
  checkPermissions(): Promise<{ sms: PermissionState }>
  requestPermissions(): Promise<{ sms: PermissionState }>
  read(options: { sinceMs: number; limit: number }): Promise<{ messages: InboxMessage[] }>
  openAppSettings(): Promise<void>
}

export const SmsInbox = registerPlugin<SmsInboxPlugin>('SmsInbox', {
  web: import.meta.env.DEV ? () => import('./smsInbox.web').then((m) => new m.SmsInboxWeb()) : undefined,
})
