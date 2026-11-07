import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { plannedReminders } from '../domain/reminders'
import type { AppState } from '../domain/types'
import { latestOnly } from '../store/singleFlight'

export async function askNotificationPermission() {
  if (!Capacitor.isNativePlatform()) return
  await LocalNotifications.requestPermissions()
}

export const syncReminders = latestOnly(async (state: AppState, now: number) => {
  if (!Capacitor.isNativePlatform()) return
  if ((await LocalNotifications.checkPermissions()).display !== 'granted') return
  const { notifications } = await LocalNotifications.getPending()
  if (notifications.length > 0) await LocalNotifications.cancel({ notifications: notifications.map(({ id }) => ({ id })) })
  const planned = plannedReminders(state, now)
  if (planned.length === 0) return
  await LocalNotifications.schedule({
    notifications: planned.map((r) => ({
      id: r.id, title: r.title, body: r.body, schedule: { at: new Date(r.at), allowWhileIdle: true }, isExactNotification: false, extra: { route: r.route },
    })),
  })
})

export const onReminderOpened = (handler: (route: string) => void) => {
  if (!Capacitor.isNativePlatform()) return
  void LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
    const route = (event.notification.extra as { route?: unknown } | undefined)?.route
    if (typeof route === 'string') handler(route)
  })
}
