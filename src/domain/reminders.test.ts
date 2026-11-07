import { describe, expect, it } from 'vitest'
import { addDebt, addManualTxn, addSubscription, emptyState, recordRepayment, toggleSubscription } from './ledger'
import { plannedReminders } from './reminders'

const NOW = new Date('2026-11-07T12:00:00').getTime()
const TODAY = '2026-11-07'
const local = (d: string) => new Date(`${d}T09:00:00`).getTime()

describe('plannedReminders', () => {
  it('schedules a future debt ask at 9am without the amount', () => {
    const s = addDebt(emptyState(), { person: 'Arun Kumar', amount: 350000, note: '', date: TODAY, askOn: '2026-11-20' })
    const r = plannedReminders(s, NOW).find((x) => x.title.includes('Arun'))
    expect(r?.at).toBe(local('2026-11-20'))
    expect(JSON.stringify(r)).not.toContain('3,500')
  })

  it('moves an overdue reminder to the next morning', () => {
    const s = addDebt(emptyState(), { person: 'A', amount: 1, note: '', date: TODAY, askOn: '2026-11-01' })
    expect(plannedReminders(s, NOW).find((x) => x.title.includes('A'))?.at).toBe(local('2026-11-08'))
  })

  it('keeps today when 9am is still ahead', () => {
    const s = addDebt(emptyState(), { person: 'A', amount: 1, note: '', date: TODAY, askOn: TODAY })
    const early = new Date('2026-11-07T07:00:00').getTime()
    expect(plannedReminders(s, early).find((x) => x.title.includes('A'))?.at).toBe(local(TODAY))
  })

  it('skips settled debts and paused subscriptions', () => {
    let s = addDebt(emptyState(), { person: 'Settled', amount: 1, note: '', date: TODAY, askOn: '2026-11-20' })
    s = recordRepayment(s, s.debts[0]!.id, 1, TODAY)
    s = addSubscription(s, { name: 'Gym', amount: 1, cycle: 'Monthly', next: '2026-11-20', categoryId: 'subs', match: 'gym' })
    s = toggleSubscription(s, s.subs[0]!.id)
    const titles = plannedReminders(s, NOW).map((x) => x.title).join()
    expect(titles).not.toMatch(/Settled|Gym/)
  })

  it('reminds about a subscription', () => {
    const s = addSubscription(emptyState(), { name: 'Netflix', amount: 1, cycle: 'Monthly', next: '2026-11-20', categoryId: 'subs', match: 'netflix' })
    expect(plannedReminders(s, NOW)[0]).toMatchObject({ title: 'Netflix renews today', at: local('2026-11-20') })
  })

  it('nudges a backup 30 days after the last one', () => {
    const s = emptyState()
    const done = { ...s, settings: { ...s.settings, lastBackupDate: '2026-11-01' } }
    expect(plannedReminders(done, NOW)[0]).toMatchObject({ title: 'Back up Kaasu', at: local('2026-12-01') })
  })

  it('nudges a first backup a week after the oldest entry, and not before data exists', () => {
    expect(plannedReminders(emptyState(), NOW)).toEqual([])
    const s = addManualTxn(emptyState(), { type: 'out', amount: 1, categoryId: 'food', payee: 'a', note: '', date: TODAY })
    expect(plannedReminders(s, NOW)[0]?.at).toBe(local('2026-11-14'))
  })

  it('uses stable unique ids, in soonest order, capped at 50', () => {
    let s = emptyState()
    for (let i = 0; i < 60; i++) s = addDebt(s, { person: `P${i}`, amount: 1, note: '', date: TODAY, askOn: '2026-11-20' })
    const a = plannedReminders(s, NOW)
    expect(a).toHaveLength(50)
    expect(new Set(a.map((x) => x.id)).size).toBe(50)
    expect(plannedReminders(s, NOW + 1000).map((x) => x.id)).toEqual(a.map((x) => x.id))
    expect(a.every((x) => Number.isInteger(x.id) && x.id > 0 && x.id <= 2147483647)).toBe(true)
  })
})
