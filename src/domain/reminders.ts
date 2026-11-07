import { addDays, diffDays, localDate } from './dates'
import { debtLeft } from './ledger'
import type { AppState } from './types'

export interface Reminder {
  id: number
  title: string
  body: string
  at: number
  route: string
}

const MAX = 50
const BACKUP_EVERY_DAYS = 30
const FIRST_BACKUP_AFTER_DAYS = 7
const hash = (text: string) => {
  let h = 7
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0
  return (h & 0x7fffffff) || 1
}
const nineAm = (date: string) => new Date(`${date}T09:00:00`).getTime()

/** Pending due dates become the next 9am that has not passed. Amounts stay off the lock screen. */
function nextMorning(date: string, now: number) {
  const today = localDate(new Date(now))
  const target = diffDays(date, today) >= 0 ? date : today
  return nineAm(target) > now ? nineAm(target) : nineAm(addDays(today, 1))
}

export function plannedReminders(s: AppState, now: number): Reminder[] {
  const list: Reminder[] = []
  for (const d of s.debts) {
    if (debtLeft(d) > 0) {
      list.push({ id: hash('debt:' + d.id), title: `Time to ask ${d.person}`, body: 'Open Kaasu to send a nudge', at: nextMorning(d.nextAsk, now), route: 'debts' })
    }
  }
  for (const x of s.subs) {
    if (x.active) list.push({ id: hash('sub:' + x.id), title: `${x.name} renews today`, body: 'Kaasu will look for the payment message', at: nextMorning(x.next, now), route: 'subs' })
  }
  for (const b of s.bills) {
    if (b.status !== 'active' || !b.dueDate) continue
    const before = nineAm(addDays(b.dueDate, -3))
    if (before > now) list.push({ id: hash('bill-before:' + b.id), title: 'Bill due in 3 days', body: 'Open Kaasu to review your bill', at: before, route: 'bills' })
    if (diffDays(b.dueDate, localDate(new Date(now))) >= -7) list.push({ id: hash('bill-due:' + b.id), title: 'Bill due', body: 'Open Kaasu to review your bill', at: nextMorning(b.dueDate, now), route: 'bills' })
  }
  const oldest = s.txns.reduce<string | null>((min, t) => (min === null || t.date < min ? t.date : min), null)
  const due = s.settings.lastBackupDate
    ? addDays(s.settings.lastBackupDate, BACKUP_EVERY_DAYS)
    : oldest && addDays(oldest, FIRST_BACKUP_AFTER_DAYS)
  if (due) list.push({ id: hash('backup'), title: 'Back up Kaasu', body: 'Keep a copy of your data somewhere other than this phone', at: nextMorning(due, now), route: 'backup' })
  const selected = list.sort((a, b) => Number(a.route === 'bills') - Number(b.route === 'bills') || a.at - b.at).slice(0, MAX).sort((a, b) => a.at - b.at)
  const ids = new Set<number>()
  for (const reminder of selected) {
    while (ids.has(reminder.id)) reminder.id = reminder.id === 0x7fffffff ? 1 : reminder.id + 1
    ids.add(reminder.id)
  }
  return selected
}
