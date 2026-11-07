import { describe, expect, it } from 'vitest'
import { applyReplace, createBackup, openBackup } from './backup'
import {
  confirmIntake, deleteStoredMessages, ignoreBefore, intakeSince, knownNames, LONG_QUEUE, MAX_FORGOTTEN, MAX_SCAN_LOG, mergeListed, newlyApproved, noteSenders, pauseSms, pendingBefore, previewIntake, previewStillHolds, recordScan,
  resumeSms, senderChoices, shouldOpenReview, smsStatus, startPoint, stopSms, storedBefore, storedBySender,
} from './intake'
import { addDebt, debtLeft, deleteDebt, deleteTxn, emptyState, ingestInbox, logBatch, logMessage, pendingMessages, scanSince } from './ledger'
import { MAX_SENDERS } from './senders'
import type { AppState, InboxMessage } from './types'

const NOW = new Date('2026-11-07T09:00:00').getTime()
const DAY = 86_400_000
const sms = (id: string, address: string, body: string, date = NOW - DAY): InboxMessage => ({ id, address, body, date })
const pay = (id: string, rupees: number, address = 'VM-INVBNK', date = NOW - DAY) => sms(id, address, `Rs ${rupees} debited from a/c 1234 to shop${id}@upi. UPI Ref 90000000${id}`, date)
const consented = (over: Partial<AppState['settings']> = {}): AppState => {
  const s = emptyState()
  return { ...s, settings: { ...s.settings, onboarded: true, smsEnabled: true, smsStartMs: NOW - 10 * DAY, approvedSenders: ['INVBNK'], ...over } }
}
const expense = { kind: 'expense', categoryId: 'food', note: '', remember: false } as const

describe('smsStatus', () => {
  it('is off when the switch is off', () => expect(smsStatus(emptyState())).toBe('off'))
  it('needs a start point and senders before it is on', () => {
    expect(smsStatus(consented({ smsStartMs: null }))).toBe('setup')
    expect(smsStatus(consented({ approvedSenders: [] }))).toBe('setup')
    expect(smsStatus(consented())).toBe('on')
  })
  it('reports paused', () => expect(smsStatus(pauseSms(consented()))).toBe('paused'))
  it('a V1 install that had SMS on still needs setup', () => {
    const s = emptyState()
    expect(smsStatus({ ...s, settings: { ...s.settings, onboarded: true, smsEnabled: true, lastScanMs: NOW } })).toBe('setup')
  })
})

describe('pause and off', () => {
  it('pause keeps the choices, and resuming to catch up keeps the scan mark', () => {
    const s = pauseSms(consented({ lastScanMs: NOW - 5 * DAY }))
    const r = resumeSms(s, NOW, true)
    expect(smsStatus(r)).toBe('on')
    expect(r.settings.approvedSenders).toEqual(['INVBNK'])
    expect(intakeSince(r, NOW)).toBe(NOW - 8 * DAY)
  })
  it('resuming from now never reads what arrived during the pause', () => {
    const r = resumeSms(pauseSms(consented({ lastScanMs: NOW - 5 * DAY })), NOW, false)
    expect(smsStatus(r)).toBe('on')
    expect(intakeSince(r, NOW)).toBe(NOW)
  })
  it('resuming from now keeps the original start point, for senders approved later', () => {
    const r = resumeSms(pauseSms(consented({ lastScanMs: NOW - 5 * DAY })), NOW, false)
    expect(r.settings.smsStartMs).toBe(NOW - 10 * DAY)
    expect(intakeSince(r, NOW + 5 * DAY)).toBe(NOW)
  })
  it('catching up after an earlier resume from now still skips that first pause', () => {
    const r = resumeSms(pauseSms(resumeSms(pauseSms(consented({ lastScanMs: NOW - 5 * DAY })), NOW, false)), NOW + DAY, true)
    expect(intakeSince(r, NOW + DAY)).toBe(NOW)
  })
  it('off clears the skipped period too', () => {
    expect(stopSms(resumeSms(pauseSms(consented()), NOW, false)).settings.smsSkipBeforeMs).toBeNull()
  })
  it('off withdraws the start point, keeping the sender list to pre-tick next time', () => {
    const s = stopSms(pauseSms(consented()))
    expect(smsStatus(s)).toBe('off')
    expect(s.settings).toMatchObject({ smsPaused: false, smsStartMs: null, approvedSenders: ['INVBNK'] })
    expect(smsStatus({ ...s, settings: { ...s.settings, smsEnabled: true } })).toBe('setup')
  })
})

describe('intakeSince', () => {
  it('never goes before the chosen start point', () => {
    expect(intakeSince(consented({ smsStartMs: NOW - DAY, lastScanMs: NOW }), NOW)).toBe(NOW - DAY)
  })
  it('uses the overlap once past the start point', () => {
    expect(intakeSince(consented({ smsStartMs: NOW - 10 * DAY, lastScanMs: NOW }), NOW)).toBe(scanSince(consented({ lastScanMs: NOW }), NOW))
  })
  it('after a replace, looks back 30 days but no further than the start point', () => {
    expect(intakeSince(consented({ smsStartMs: NOW - 90 * DAY, lastScanMs: 0 }), NOW)).toBe(NOW - 30 * DAY)
    expect(intakeSince(consented({ smsStartMs: NOW - 10 * DAY, lastScanMs: 0 }), NOW)).toBe(NOW - 10 * DAY)
  })
})

describe('startPoint', () => {
  it('from now on is now', () => expect(startPoint(null, NOW)).toBe(NOW))
  it('a date is the start of that local day', () => expect(startPoint('2026-11-01', NOW)).toBe(new Date('2026-11-01T00:00:00').getTime()))
  it('today is allowed', () => expect(startPoint('2026-11-07', NOW)).toBeLessThan(NOW))
  it.each(['2026-11-08', '2999-01-01'])('refuses the future date %s', (d) => expect(() => startPoint(d, NOW)).toThrow('passed'))
  it.each(['', 'yesterday', '2026-13-45', '2026-02-31'])('refuses %j', (d) => expect(() => startPoint(d, NOW)).toThrow('date'))
  it('clamps a date before 1970 to 0', () => expect(startPoint('1960-01-01', NOW)).toBe(0))
})

describe('noteSenders', () => {
  it('asks once about a new name', () => {
    const s = noteSenders(consented({ declinedSenders: ['NOPE'] }), [{ name: 'INVBNK', count: 2 }, { name: 'NOPE', count: 1 }, { name: 'NEWBNK', count: 3 }])
    expect(s.settings.pendingSenders).toEqual(['NEWBNK'])
    const again = noteSenders(s, [{ name: 'NEWBNK', count: 4 }])
    expect(again).toBe(s)
  })
  it('returns the same state when nothing is new', () => {
    const s = consented()
    expect(noteSenders(s, [{ name: 'INVBNK', count: 2 }])).toBe(s)
  })
  it('stores names only', () => {
    const s = noteSenders(consented(), [{ name: 'NEWBNK', count: 3 }])
    expect(JSON.stringify(s.settings)).not.toContain('"count"')
  })
  it('ignores anything native should never have sent', () => {
    const listed = [{ name: '9876543210', count: 1 }, { name: 'VM-RAW', count: 1 }, { name: 'A'.repeat(65), count: 1 }]
    const s = consented()
    expect(noteSenders(s, listed)).toBe(s)
  })
  it('is bounded', () => {
    const listed = Array.from({ length: MAX_SENDERS + 50 }, (_, i) => ({ name: `S${i}`, count: 1 }))
    const s = noteSenders(consented(), listed)
    expect(s.settings.pendingSenders).toHaveLength(MAX_SENDERS)
    expect(s.settings.sendersCutOff).toBe(true)
  })
  it('still offers a new bank when 500 names are already declined', () => {
    const declinedSenders = Array.from({ length: MAX_SENDERS }, (_, i) => `D${i}`)
    const s = noteSenders(consented({ declinedSenders }), [{ name: 'NEWBNK', count: 1 }])
    expect(s.settings.pendingSenders).toEqual(['NEWBNK'])
    expect(s.settings.sendersCutOff).toBe(false)
  })
  it('flags a cut-off list, and clears the flag once a scan is complete', () => {
    const cut = noteSenders(consented(), [], true)
    expect(cut.settings.sendersCutOff).toBe(true)
    expect(noteSenders(cut, [], true)).toBe(cut)
    expect(noteSenders(cut, []).settings.sendersCutOff).toBe(false)
  })
})

describe('known names and merging a search', () => {
  it('lists every name that already has an answer', () => {
    expect([...knownNames(consented({ declinedSenders: ['B'], pendingSenders: ['C'] }))].sort()).toEqual(['B', 'C', 'INVBNK'])
  })
  it('adds found senders, keeping the higher count of a repeat', () => {
    expect(mergeListed([{ name: 'A', count: 2 }, { name: 'B', count: 1 }], [{ name: 'B', count: 5 }, { name: 'C', count: 1 }]))
      .toEqual([{ name: 'A', count: 2 }, { name: 'B', count: 5 }, { name: 'C', count: 1 }])
  })
})

describe('senderChoices', () => {
  const listed = [{ name: 'SWIGGY', count: 40 }, { name: 'HDFCBK', count: 9 }, { name: 'SBIINB', count: 2 }]
  it('suggests likely banks without ticking them', () => {
    const rows = senderChoices(emptyState(), listed)
    expect(rows.map((r) => r.name)).toEqual(['HDFCBK', 'SBIINB', 'SWIGGY'])
    expect(rows.every((r) => !r.approved)).toBe(true)
    expect(rows.find((r) => r.name === 'HDFCBK')?.likely).toBe(true)
    expect(rows.find((r) => r.name === 'SWIGGY')?.likely).toBe(false)
  })
  it('suggests senders Kaasu already holds payments from, for a V1 install', () => {
    const s = ingestInbox(emptyState(), [pay('1', 10, 'VM-ODDNAME')], NOW).state
    expect(senderChoices(s, [{ name: 'ODDNAME', count: 1 }, { name: 'SWIGGY', count: 99 }])[0]).toMatchObject({ name: 'ODDNAME', likely: true, approved: false })
  })
  it('shows approved first, ticked, then new ones, and keeps names with no recent messages', () => {
    const s = consented({ approvedSenders: ['INVBNK'], pendingSenders: ['NEWONE'], declinedSenders: ['OLDONE'] })
    const rows = senderChoices(s, listed)
    expect(rows[0]).toMatchObject({ name: 'INVBNK', count: 0, approved: true })
    expect(rows[1]).toMatchObject({ name: 'NEWONE', isNew: true, approved: false })
    expect(rows.map((r) => r.name)).toContain('OLDONE')
  })
  it('drops invalid names', () => {
    expect(senderChoices(emptyState(), [{ name: '9876543210', count: 1 }])).toEqual([])
  })
})

describe('preview', () => {
  const inbox = [
    pay('1', 100), pay('2', 300), pay('3', 50, 'AD-OTHBNK-S'),
    sms('4', 'VM-INVBNK', '123456 is your OTP for a payment of Rs.2,000.'),
    sms('5', 'VM-INVBNK', 'Sent Rs.100 to shop1@upi. UPI Ref 900000001'),
  ]
  const choice = { startMs: NOW - DAY * 2, approved: ['INVBNK', 'OTHBNK'], declined: ['SWIGGY'] }

  it('shows payments and the amount range by sender', () => {
    const p = previewIntake(emptyState(), inbox, NOW)
    expect(p.senders).toEqual([{ sender: 'INVBNK', payments: 2, minPaise: 10000, maxPaise: 30000 }, { sender: 'OTHBNK', payments: 1, minPaise: 5000, maxPaise: 5000 }])
    expect(p).toMatchObject({ added: 3, skipped: 1, read: 5 })
  })

  it('saves nothing', () => {
    const s = emptyState()
    const before = JSON.stringify(s)
    previewIntake(s, inbox, NOW)
    expect(JSON.stringify(s)).toBe(before)
  })

  it('matches what confirming adds, on a state that already holds messages', () => {
    let s = ingestInbox(consented({ smsStartMs: null }), [pay('1', 100), pay('9', 70)], NOW - DAY).state
    s = logMessage(s, pendingMessages(s)[0]!.id, expense)
    const before = pendingMessages(s).length
    const p = previewIntake(s, inbox, NOW)
    const after = confirmIntake(s, choice, inbox, NOW)
    expect(pendingMessages(after).length - before).toBe(p.added)
    expect(p.senders.reduce((sum, x) => sum + x.payments, 0)).toBe(p.added)
  })

  it('an empty preview is honest', () => {
    expect(previewIntake(emptyState(), [], NOW)).toEqual({ senders: [], added: 0, skipped: 0, read: 0 })
  })
})

describe('a preview that a scan overtook', () => {
  const inbox = [pay('1', 100, 'AD-NEWBNK')]
  it('still holds when nothing changed', () => {
    const s = consented()
    expect(previewStillHolds(s, previewIntake(s, inbox, NOW), inbox, NOW)).toBe(true)
  })
  it('no longer holds when a scan added the same payment first', () => {
    const s = consented()
    const preview = previewIntake(s, inbox, NOW)
    const later = recordScan(s, [sms('9', 'VM-INVBNK', 'Sent Rs.100 to shop1@upi. UPI Ref 900000001')], NOW)
    expect(previewStillHolds(later, preview, inbox, NOW)).toBe(false)
  })
})

describe('newlyApproved', () => {
  it('is only the senders just ticked once consent exists', () => {
    expect(newlyApproved(consented(), ['INVBNK', 'NEWBNK'])).toEqual(['NEWBNK'])
  })
  it('is every sender at first setup, even ones pre-ticked from before', () => {
    expect(newlyApproved(consented({ smsStartMs: null }), ['INVBNK', 'NEWBNK'])).toEqual(['INVBNK', 'NEWBNK'])
  })
})

describe('confirmIntake', () => {
  const choice = { startMs: NOW - 2 * DAY, approved: ['INVBNK'], declined: ['SWIGGY'] }
  it('records consent, clears the asks and queues the payments', () => {
    const s = confirmIntake({ ...emptyState(), settings: { ...emptyState().settings, pendingSenders: ['SWIGGY'] } }, choice, [pay('1', 100)], NOW)
    expect(smsStatus(s)).toBe('on')
    expect(s.settings).toMatchObject({ smsStartMs: NOW - 2 * DAY, approvedSenders: ['INVBNK'], declinedSenders: ['SWIGGY'], pendingSenders: [], lastScanMs: NOW, onboarded: false })
    expect(pendingMessages(s)).toHaveLength(1)
    expect(s.settings.scanLog).toEqual([{ at: NOW, read: 1, kept: 1, skipped: 0 }])
  })
  it('adding a sender later leaves the scan mark alone, so the others lose nothing', () => {
    const s = consented({ lastScanMs: NOW - DAY, approvedSenders: ['OTHBNK'] })
    const out = confirmIntake(s, { startMs: NOW - 10 * DAY, approved: ['OTHBNK', 'INVBNK'], declined: [] }, [pay('1', 100)], NOW)
    expect(out.settings.lastScanMs).toBe(NOW - DAY)
  })
  it.each([
    ['no senders', { ...choice, approved: [] }],
    ['a personal number', { ...choice, approved: ['9876543210'] }],
    ['a raw header', { ...choice, approved: ['VM-INVBNK'] }],
    ['too many', { ...choice, approved: Array.from({ length: MAX_SENDERS + 1 }, (_, i) => `S${i}`) }],
    ['a future start', { ...choice, startMs: NOW + 1 }],
    ['a negative start', { ...choice, startMs: -1 }],
    ['a non-integer start', { ...choice, startMs: Number.NaN }],
  ])('refuses %s, changing nothing', (_name, bad) => {
    expect(() => confirmIntake(emptyState(), bad, [], NOW)).toThrow()
  })
  it('bounds the declined list', () => {
    const declined = Array.from({ length: MAX_SENDERS + 5 }, (_, i) => `S${i}`)
    const saved = confirmIntake(emptyState(), { ...choice, declined }, [], NOW).settings.declinedSenders
    expect(saved).toHaveLength(MAX_SENDERS)
    expect(saved.at(-1)).toBe(declined[MAX_SENDERS - 1])
  })
  it('keeps newly declined senders ahead of older answers when choices exceed the cap', () => {
    const old = Array.from({ length: 450 }, (_, i) => `OLD${i}`)
    const pending = ['NEW0', 'HDFCBK', ...Array.from({ length: 98 }, (_, i) => `NEW${i + 1}`)]
    const state = consented({ declinedSenders: old, pendingSenders: pending })
    const declined = senderChoices(state, []).filter((row) => row.name !== 'NEW0' && row.name !== 'INVBNK').map((row) => row.name)
    expect(declined.length).toBeGreaterThan(MAX_SENDERS)
    const saved = confirmIntake(state, { startMs: NOW - DAY, approved: ['INVBNK', 'NEW0'], declined }, [], NOW)
    expect(saved.settings.declinedSenders).toHaveLength(MAX_SENDERS)
    expect(saved.settings.declinedSenders).toContain('HDFCBK')
    expect(saved.settings.declinedSenders).not.toContain('OLD0')
    expect(saved.settings.declinedSenders).toContain('OLD449')
    expect(noteSenders(saved, [{ name: 'HDFCBK', count: 1 }]).settings.pendingSenders).not.toContain('HDFCBK')
  })
  it('keeps highest-ranked newly declined names when they alone exceed the cap', () => {
    const state = consented()
    const listed = [{ name: 'HDFCBK', count: 1 }, ...Array.from({ length: MAX_SENDERS + 10 }, (_, i) => ({ name: `NOISE${i}`, count: 1 }))]
    const declined = senderChoices(state, listed).filter((row) => !row.approved).map((row) => row.name)
    const saved = confirmIntake(state, { startMs: NOW - DAY, approved: ['INVBNK'], declined }, [], NOW)
    expect(saved.settings.declinedSenders).toHaveLength(MAX_SENDERS)
    expect(saved.settings.declinedSenders).toContain('HDFCBK')
    expect(saved.settings.declinedSenders).not.toContain(declined.at(-1))
  })
  it('clears the cut-off notice, which the next scan sets again if it still applies', () => {
    expect(confirmIntake(consented({ sendersCutOff: true }), choice, [], NOW).settings.sendersCutOff).toBe(false)
  })
})

describe('activity log', () => {
  it('holds counts only, never text or excluded senders', () => {
    const inbox = [pay('1', 100), sms('2', 'VM-INVBNK', '123456 is your OTP. SECRETWORD')]
    const s = recordScan(consented(), inbox, NOW)
    expect(s.settings.scanLog).toEqual([{ at: NOW, read: 2, kept: 1, skipped: 1 }])
    expect(Object.keys(s.settings.scanLog[0]!).sort()).toEqual(['at', 'kept', 'read', 'skipped'])
    expect(JSON.stringify(s.settings)).not.toContain('SECRETWORD')
    expect(JSON.stringify(s.settings)).not.toContain('123456')
  })
  it('counts a re-read message as read, not kept', () => {
    const once = recordScan(consented(), [pay('1', 100)], NOW)
    const twice = recordScan(once, [pay('1', 100), pay('2', 200)], NOW + 1)
    expect(twice.settings.scanLog.at(-1)).toEqual({ at: NOW + 1, read: 2, kept: 1, skipped: 0 })
  })
  it('updates the last line when nothing changed, so a 30-second scan cannot flood it', () => {
    let s = recordScan(consented(), [], NOW)
    s = recordScan(s, [], NOW + 30_000)
    s = recordScan(s, [], NOW + 60_000)
    expect(s.settings.scanLog).toEqual([{ at: NOW + 60_000, read: 0, kept: 0, skipped: 0 }])
  })
  it('is bounded, keeping the newest', () => {
    let s = consented()
    for (let i = 0; i < MAX_SCAN_LOG + 5; i++) s = recordScan(s, [pay(String(i), 10 + i, 'VM-INVBNK', NOW - DAY + i * 600_000)], NOW + i)
    expect(s.settings.scanLog).toHaveLength(MAX_SCAN_LOG)
    expect(s.settings.scanLog.at(-1)?.at).toBe(NOW + MAX_SCAN_LOG + 4)
  })
})

describe('backlog triage', () => {
  const queued = () => ingestInbox(consented(), [pay('1', 100, undefined, NOW - 5 * DAY), pay('2', 200, undefined, NOW - 3 * DAY), pay('3', 300, undefined, NOW - DAY)], NOW).state
  it('ignores what came before a date, and only that', () => {
    const s = queued()
    expect(pendingBefore(s, NOW - 2 * DAY).map((m) => m.nativeId)).toEqual(['1', '2'])
    const out = ignoreBefore(s, NOW - 2 * DAY)
    expect(pendingMessages(out).map((m) => m.nativeId)).toEqual(['3'])
    expect(out.messages.filter((m) => m.status === 'ignored')).toHaveLength(2)
    expect(out.txns).toEqual([])
  })
  it('leaves logged messages alone', () => {
    let s = queued()
    s = logMessage(s, pendingMessages(s)[0]!.id, expense)
    expect(ignoreBefore(s, NOW).messages.filter((m) => m.status === 'logged')).toHaveLength(1)
  })
  it('batch logging still works on what is left', () => {
    const left = ignoreBefore(queued(), NOW - 2 * DAY)
    expect(logBatch(left, pendingMessages(left).map((m) => m.id), 'food', '').txns).toHaveLength(1)
  })
  it('a long queue does not open by itself', () => {
    expect(shouldOpenReview(0)).toBe(false)
    expect(shouldOpenReview(1)).toBe(true)
    expect(shouldOpenReview(LONG_QUEUE)).toBe(true)
    expect(shouldOpenReview(LONG_QUEUE + 1)).toBe(false)
  })
})

describe('deleting stored messages', () => {
  const held = () => ingestInbox(consented({ approvedSenders: ['INVBNK', 'OTHBNK'] }), [
    pay('1', 100, 'VM-INVBNK', NOW - 5 * DAY), pay('2', 200, 'AD-INVBNK-S', NOW - 3 * DAY), pay('3', 300, 'VM-OTHBNK', NOW - DAY),
  ], NOW).state
  const logAll = (s: AppState) => pendingMessages(s).reduce((state, m) => logMessage(state, m.id, expense), s)

  it('groups by core sender, counting what is still waiting', () => {
    const start = held()
    const s = logMessage(start, pendingMessages(start)[0]!.id, expense)
    expect(storedBySender(s)).toEqual([{ sender: 'INVBNK', count: 2, waiting: 1 }, { sender: 'OTHBNK', count: 1, waiting: 1 }])
  })
  it('deletes by sender across prefixes, keeping entries', () => {
    const s = logAll(held())
    const out = deleteStoredMessages(s, { sender: 'INVBNK' })
    expect(out.messages.map((m) => m.nativeId)).toEqual(['3'])
    expect(out.txns).toEqual(s.txns)
    expect(JSON.stringify(out)).not.toContain('shop1@upi. UPI Ref')
  })
  it('deletes by date, keeping entries', () => {
    const s = logAll(held())
    expect(storedBefore(s, NOW - 2 * DAY).map((m) => m.nativeId)).toEqual(['1', '2'])
    const out = deleteStoredMessages(s, { beforeMs: NOW - 2 * DAY })
    expect(out.messages.map((m) => m.nativeId)).toEqual(['3'])
    expect(out.txns).toHaveLength(3)
  })
  it('a rescan never brings a deleted message back', () => {
    const out = deleteStoredMessages(logAll(held()), { sender: 'INVBNK' })
    const again = ingestInbox(out, [pay('1', 100, 'VM-INVBNK', NOW - 5 * DAY)], NOW + 1).state
    expect(again.messages.map((m) => m.nativeId)).toEqual(['3'])
    expect(pendingMessages(again)).toEqual([])
  })
  it('stores only native ids for that, and bounds them', () => {
    const out = deleteStoredMessages(held(), { sender: 'INVBNK' })
    expect(out.settings.forgottenSmsIds).toEqual(['1', '2'])
    const full = consented({ forgottenSmsIds: Array.from({ length: MAX_FORGOTTEN }, (_, i) => `f${i}`) })
    const more = deleteStoredMessages(ingestInbox(full, [pay('9', 10)], NOW).state, { sender: 'INVBNK' })
    expect(more.settings.forgottenSmsIds).toHaveLength(MAX_FORGOTTEN)
    expect(more.settings.forgottenSmsIds.at(-1)).toBe('9')
  })
  it('deleting nothing changes nothing', () => {
    const s = held()
    expect(deleteStoredMessages(s, { sender: 'NOBODY' })).toBe(s)
  })

  it('deleteTxn removes an entry whose message is gone, without requeueing or throwing', () => {
    const out = deleteStoredMessages(logAll(held()), { sender: 'INVBNK' })
    const linked = out.txns.find((t) => !out.messages.some((m) => m.id === t.messageId))!
    const after = deleteTxn(out, linked.id)
    expect(after.txns).toHaveLength(2)
    expect(after.messages).toEqual(out.messages)
    expect(pendingMessages(after)).toEqual([])
  })
  it('deleteTxn still requeues a message that was kept', () => {
    const out = deleteStoredMessages(logAll(held()), { sender: 'INVBNK' })
    const kept = out.txns.find((t) => out.messages.some((m) => m.id === t.messageId))!
    expect(pendingMessages(deleteTxn(out, kept.id)).map((m) => m.nativeId)).toEqual(['3'])
  })
  it('deleteTxn still removes both parts of a repayment and reverses the debt', () => {
    let s = addDebt(consented(), { person: 'Invented Friend', amount: 1000, note: '', date: '2026-11-01', askOn: '2026-11-20' })
    s = ingestInbox(s, [sms('7', 'VM-INVBNK', 'INR 50.00 credited to A/c XX4821 from Invented Friend on 07-11-26.')], NOW).state
    s = logMessage(s, pendingMessages(s)[0]!.id, { kind: 'repaid', debtId: s.debts[0]!.id, note: '' })
    expect(s.txns.filter((t) => t.messageId)).toHaveLength(2)
    const out = deleteStoredMessages(s, { sender: 'INVBNK' })
    const after = deleteTxn(out, out.txns.find((t) => t.categoryId === 'repay')!.id)
    expect(after.txns.filter((t) => t.messageId)).toEqual([])
    expect(debtLeft(after.debts[0]!)).toBe(1000)
  })
  it('deleteDebt copes with a message that is gone', () => {
    let s = ingestInbox(consented(), [pay('1', 100)], NOW).state
    s = logMessage(s, pendingMessages(s)[0]!.id, { kind: 'lent', debtId: null, person: 'Invented Friend', askOn: '2026-11-20', note: '' })
    const after = deleteDebt(deleteStoredMessages(s, { sender: 'INVBNK' }), s.debts[0]!.id)
    expect(after.txns).toEqual([])
    expect(after.messages).toEqual([])
  })
  it('a backup with entries whose message is gone still opens', async () => {
    const out = deleteStoredMessages(logAll(held()), { sender: 'INVBNK' })
    const { data } = await openBackup(await createBackup(out, 'invented password', '2026-11-07'), 'invented password')
    expect(data.txns).toHaveLength(3)
    expect(data.messages).toHaveLength(1)
  })
})

describe('replacing from a backup', () => {
  it('keeps this phone\'s consent, and a phone with none stays with none', async () => {
    const source = ingestInbox(consented(), [pay('1', 100)], NOW).state
    const { data } = await openBackup(await createBackup(source, 'invented password', '2026-11-07'), 'invented password')
    const fresh = applyReplace(emptyState(), data)
    expect(fresh.settings.smsStartMs).toBeNull()
    expect(fresh.settings.approvedSenders).toEqual([])
    expect(smsStatus({ ...fresh, settings: { ...fresh.settings, smsEnabled: true } })).toBe('setup')
    const mine = applyReplace(consented({ approvedSenders: ['OTHBNK'] }), data)
    expect(mine.settings.approvedSenders).toEqual(['OTHBNK'])
    expect(mine.messages).toHaveLength(1)
  })
})
