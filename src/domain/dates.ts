import type { Cycle } from './types'

const parts = (date: string) => date.split('-').map(Number) as [number, number, number]
const utc = (date: string) => {
  const [y, m, d] = parts(date)
  return Date.UTC(y, m - 1, d)
}
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export const localDate = (d: Date = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** A real calendar day, so 2026-02-29 and 2026-13-01 are rejected instead of rolled over. */
export function isDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const time = Date.parse(`${text}T00:00:00Z`)
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === text
}
export const addDays = (date: string, days: number) => fromUtc(utc(date) + days * 86_400_000)
export const diffDays = (a: string, b: string) => Math.round((utc(a) - utc(b)) / 86_400_000)
export const dayOf = (date: string) => parts(date)[2]
export const monthOf = (date: string) => date.slice(0, 7)

export function addCycle(date: string, cycle: Cycle, anchorDay: number): string {
  const [y, m] = parts(date)
  const total = y * 12 + (m - 1) + (cycle === 'Yearly' ? 12 : 1)
  const year = Math.floor(total / 12)
  const month = total % 12
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return fromUtc(Date.UTC(year, month, Math.min(anchorDay, last)))
}

export const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const total = y * 12 + (m - 1) + by
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`
}

export const formatDate = (date: string) =>
  new Date(utc(date)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
export const formatMonth = (month: string) =>
  new Date(utc(month + '-01')).toLocaleDateString('en-IN', { month: 'long', timeZone: 'UTC' })
