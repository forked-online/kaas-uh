import { describe, expect, it } from 'vitest'
import { applyReplace, createBackup, openBackup } from '../domain/backup'
import { confirmIntake, intakeSince, newlyApproved, pauseSms, previewIntake, resumeSms, smsStatus, stopSms } from '../domain/intake'
import { emptyState, logMessage, pendingMessages } from '../domain/ledger'
import { coreSender, MAX_SENDERS } from '../domain/senders'
import type { AppState, InboxMessage } from '../domain/types'
import { SmsInboxWeb } from '../native/smsInbox.web'
import { loadState, MemoryDb } from './persist'
import { readApproved, scanInbox, type SmsReader } from './smsScan'

const NOW = new Date('2026-11-07T09:00:00').getTime()
const DAY = 86_400_000
const msg = (id: string, address: string, body: string, date = NOW - DAY): InboxMessage => ({ id, address, body, date })

// Every value is invented.
const INBOX = [
  msg('101', 'VM-INVBNK', 'Rs 125 debited from a/c XX0000 to fake@upi. UPI Ref 000000000001', 1768435200000),
  msg('201', 'VM-INVBNK', 'Rs 40 debited from a/c XX0000 to tea@upi. UPI Ref 000000000002'),
  msg('202', 'AD-INVBNK-S', 'Rs 60 debited from a/c XX0000 to lunch@upi. UPI Ref 000000000003'),
  msg('203', 'VM-INVBNK', '123456 is your OTP for a payment of Rs.2,000. OTPSECRET'),
  msg('204', 'VM-PIZZAS', 'Rs 199 paid to your wallet. EXCLUDEDSECRET'),
  msg('205', '+919800000000', 'I paid Rs 500 to him. PERSONALSECRET'),
]

/** Follows the native contract and records every call, so tests can see exactly what crossed over. */
function fakeNative(inbox = INBOX, permission: 'granted' | 'prompt' = 'granted') {
  const calls: { method: string; sinceMs: number; senders?: string[] }[] = []
  const returned: InboxMessage[] = []
  const api: SmsReader = {
    checkPermissions: async () => ({ sms: permission }),
    listSenders: async ({ sinceMs }) => {
      calls.push({ method: 'listSenders', sinceMs })
      const counts = new Map<string, number>()
      for (const m of inbox) {
        const core = m.date > sinceMs ? coreSender(m.address) : null
        if (core) counts.set(core, (counts.get(core) ?? 0) + 1)
      }
      return { senders: [...counts].map(([name, count]) => ({ name, count })), truncated: false }
    },
    read: async ({ sinceMs, limit, senders }) => {
      calls.push({ method: 'read', sinceMs, senders })
      const messages = inbox.filter((m) => m.date > sinceMs && senders.includes(coreSender(m.address) ?? '')).sort((a, b) => a.date - b.date).slice(0, limit)
      returned.push(...messages)
      return { messages, more: messages.length === limit }
    },
  }
  return { api, calls, returned }
}

const holder = (start: AppState) => {
  let state = start
  return { current: () => state, commit: (next: AppState) => { state = next }, get: () => state }
}

// Frozen shape of what V1 wrote: onboarded, SMS on, messages and entries, and no consent fields.
const V1_MESSAGE = { id: 'm-1', nativeId: '101', from: 'VM-INVBNK', body: INBOX[0]!.body, receivedAt: INBOX[0]!.date, status: 'logged', amount: 12500, type: 'out', ref: '000000000001', account: '0000', payee: 'fake' }
const V1_PENDING = { ...V1_MESSAGE, id: 'm-2', nativeId: '100', body: 'Rs 9 debited from a/c XX0000 to old@upi. UPI Ref 000000000009', status: 'pending', amount: 900, ref: '000000000009', payee: 'old' }
const V1_TXN = { id: 't-1', type: 'out', amount: 12500, categoryId: 'food', payee: 'Fake', note: 'chai', date: '2026-01-15', source: 'sms', messageId: 'm-1' }
const V1_SETTINGS = { lastScanMs: NOW - 2 * DAY, lastScanSkipped: 3, lastBackupDate: '2026-01-14', onboarded: true, smsEnabled: true }
const v1Db = () => {
  const db = new MemoryDb()
  const put = (collection: string, id: string, value: unknown) => db.rows.set(`${collection}/${id}`, { collection, id, json: JSON.stringify(value) })
  put('messages', V1_MESSAGE.id, V1_MESSAGE)
  put('messages', V1_PENDING.id, V1_PENDING)
  put('txns', V1_TXN.id, V1_TXN)
  put('meta', 'settings', V1_SETTINGS)
  return db
}
const consented = (over: Partial<AppState['settings']> = {}): AppState => {
  const s = emptyState()
  return { ...s, settings: { ...s.settings, onboarded: true, smsEnabled: true, smsStartMs: NOW - 10 * DAY, approvedSenders: ['INVBNK'], ...over } }
}

describe('scanInbox', () => {
  it.each([
    ['no consent', { smsStartMs: null }],
    ['no senders', { approvedSenders: [] }],
    ['the switch off', { smsEnabled: false }],
    ['a pause', { smsPaused: true }],
  ])('asks native for nothing with %s', async (_name, over) => {
    const { api, calls } = fakeNative()
    const h = holder(consented(over))
    const before = h.get()
    await scanInbox(api, h.current, h.commit, NOW)
    expect(calls).toEqual([])
    expect(h.get()).toBe(before)
  })

  it('asks native for nothing without the permission', async () => {
    const { api, calls } = fakeNative(INBOX, 'prompt')
    const h = holder(consented())
    await scanInbox(api, h.current, h.commit, NOW)
    expect(calls).toEqual([])
  })

  it('only asks for approved senders, and excluded text never arrives', async () => {
    const { api, calls, returned } = fakeNative()
    const h = holder(consented())
    await scanInbox(api, h.current, h.commit, NOW)
    expect(calls.filter((c) => c.method === 'read').every((c) => c.senders?.join() === 'INVBNK')).toBe(true)
    const crossed = JSON.stringify(returned)
    expect(crossed).not.toContain('EXCLUDEDSECRET')
    expect(crossed).not.toContain('PERSONALSECRET')
    expect(pendingMessages(h.get()).map((m) => m.nativeId)).toEqual(['201', '202'])
  })

  it('never stores skipped or excluded text, and logs counts', async () => {
    const { api } = fakeNative()
    const h = holder(consented())
    await scanInbox(api, h.current, h.commit, NOW)
    const saved = JSON.stringify(h.get())
    for (const secret of ['OTPSECRET', 'EXCLUDEDSECRET', 'PERSONALSECRET']) expect(saved).not.toContain(secret)
    expect(h.get().settings.scanLog).toEqual([{ at: NOW, read: 3, kept: 2, skipped: 1 }])
  })

  it('asks once about a new sender, by name, without reading it', async () => {
    const { api, calls } = fakeNative()
    const h = holder(consented())
    await scanInbox(api, h.current, h.commit, NOW)
    await scanInbox(api, h.current, h.commit, NOW + 30_000)
    expect(h.get().settings.pendingSenders).toEqual(['PIZZAS'])
    expect(calls.filter((c) => c.method === 'read').flatMap((c) => c.senders)).not.toContain('PIZZAS')
  })

  it('does not ask again about a sender the user said no to', async () => {
    const { api } = fakeNative()
    const h = holder(consented({ declinedSenders: ['PIZZAS'] }))
    await scanInbox(api, h.current, h.commit, NOW)
    expect(h.get().settings.pendingSenders).toEqual([])
  })

  it('starts no earlier than the chosen start point', async () => {
    const { api, calls } = fakeNative()
    const h = holder(consented({ smsStartMs: NOW - 2 * DAY, lastScanMs: 0 }))
    await scanInbox(api, h.current, h.commit, NOW)
    expect(calls.every((c) => c.sinceMs === NOW - 2 * DAY)).toBe(true)
  })

  it.each([['paused', pauseSms], ['turned off', stopSms]])('drops what it read when %s mid-scan', async (_name, change) => {
    const { api } = fakeNative()
    const h = holder(consented())
    const slow: SmsReader = { ...api, read: async (o) => { const r = await api.read(o); h.commit(change(h.get())); return r } }
    await scanInbox(slow, h.current, h.commit, NOW)
    expect(h.get().messages).toEqual([])
    expect(h.get().settings.scanLog).toEqual([])
  })

  it('stops before reading text if paused while listing senders', async () => {
    const { api, calls } = fakeNative()
    const h = holder(consented())
    const slow: SmsReader = { ...api, listSenders: async (o) => { const r = await api.listSenders(o); h.commit(pauseSms(h.get())); return r } }
    await scanInbox(slow, h.current, h.commit, NOW)
    expect(calls.map((c) => c.method)).toEqual(['listSenders'])
  })

  it('drops a sender unticked during a scan', async () => {
    const { api } = fakeNative()
    const h = holder(consented({ approvedSenders: ['INVBNK', 'PIZZAS'] }))
    const slow: SmsReader = { ...api, read: async (o) => { const r = await api.read(o); h.commit({ ...h.get(), settings: { ...h.get().settings, approvedSenders: ['PIZZAS'] } }); return r } }
    await scanInbox(slow, h.current, h.commit, NOW)
    expect(h.get().messages.every((m) => coreSender(m.from) === 'PIZZAS')).toBe(true)
  })
})

describe('cut-off sender lists', () => {
  it('tells native which names already have an answer, and flags a cut-off list', async () => {
    const { api } = fakeNative()
    const seen: (string[] | undefined)[] = []
    const cut: SmsReader = { ...api, listSenders: async (o) => { seen.push(o.known); return { ...(await api.listSenders(o)), truncated: true } } }
    const h = holder(consented({ declinedSenders: ['NOPE'], pendingSenders: ['ASKED'] }))
    await scanInbox(cut, h.current, h.commit, NOW)
    expect(seen[0]?.sort()).toEqual(['ASKED', 'INVBNK', 'NOPE'])
    expect(h.get().settings.sendersCutOff).toBe(true)
    await scanInbox(api, h.current, h.commit, NOW + 30_000)
    expect(h.get().settings.sendersCutOff).toBe(false)
  })
})

describe('Resume from now, then approving a sender later', () => {
  const on = (day: number) => new Date(`2026-11-${String(day).padStart(2, '0')}T09:00:00`).getTime()
  const payment = (id: string, address: string, day: number) => msg(id, address, `Rs ${day}0 debited from a/c XX0000 to shop${id}@upi. UPI Ref 6000000${id}`, on(day))
  const inbox = [
    payment('11', 'VM-INVBNK', 2), payment('12', 'VM-INVBNK', 5), payment('13', 'VM-INVBNK', 7), payment('14', 'VM-INVBNK', 11),
    payment('21', 'VM-NEWBNK', 2), payment('22', 'VM-NEWBNK', 6), payment('23', 'VM-NEWBNK', 11),
  ]
  it('offers the new sender\'s history, and never reads the paused period of those already approved', async () => {
    const { api, calls, returned } = fakeNative(inbox)
    const h = holder(confirmIntake(emptyState(), { startMs: on(1), approved: ['INVBNK'], declined: [] }, [], on(1)))
    h.commit(pauseSms(h.get()))
    h.commit(resumeSms(h.get(), on(10), false))
    await scanInbox(api, h.current, h.commit, on(10))
    await scanInbox(api, h.current, h.commit, on(12))
    expect(h.get().settings.smsStartMs).toBe(on(1))
    expect(intakeSince(h.get(), on(12))).toBe(on(10))

    const senders = newlyApproved(h.get(), ['INVBNK', 'NEWBNK'])
    expect(senders).toEqual(['NEWBNK'])
    const history = await readApproved(api, h.get().settings.smsStartMs!, senders)
    expect(history.map((m) => m.id)).toEqual(['21', '22', '23'])
    expect(previewIntake(h.get(), history, on(12)).added).toBe(3)
    h.commit(confirmIntake(h.get(), { startMs: on(1), approved: ['INVBNK', 'NEWBNK'], declined: [] }, history, on(12)))
    await scanInbox(api, h.current, h.commit, on(12) + 30_000)

    expect(h.get().messages.map((m) => m.nativeId).sort()).toEqual(['14', '21', '22', '23'])
    const crossed = returned.map((m) => m.id)
    for (const paused of ['11', '12', '13']) expect(crossed).not.toContain(paused)
    expect(calls.filter((c) => c.method === 'read' && c.senders?.includes('INVBNK')).every((c) => c.sinceMs >= on(10))).toBe(true)
  })
})

describe('readApproved', () => {
  it('keeps paging when a message deleted mid-read makes a page short', async () => {
    const all = Array.from({ length: 4500 }, (_, i) => msg(String(i), 'VM-INVBNK', 'Rs 1 debited', NOW - 4500 + i))
    const { api } = fakeNative(all)
    let first = true
    const shrinking: SmsReader = {
      ...api,
      read: async (o) => {
        const r = await api.read(o)
        if (!first) return r
        first = false
        return { messages: r.messages.filter((m) => m.id !== '500'), more: r.more }
      },
    }
    const got = await readApproved(shrinking, 0, ['INVBNK'])
    expect(got.map((m) => m.id)).toContain('4499')
    expect(got).toHaveLength(4499)
  })
  it('stops when native says there is no more, whatever the page size', async () => {
    const { api, calls } = fakeNative(Array.from({ length: 2000 }, (_, i) => msg(String(i), 'VM-INVBNK', 'x', NOW - 3000 + i)))
    const exact: SmsReader = { ...api, read: async (o) => ({ ...(await api.read(o)), more: false }) }
    await readApproved(exact, 0, ['INVBNK'])
    expect(calls).toHaveLength(1)
  })
  it('fails rather than losing messages when a whole page vanished, so the next scan retries', async () => {
    const { api } = fakeNative()
    const empty: SmsReader = { ...api, read: async () => ({ messages: [], more: true }) }
    await expect(readApproved(empty, 0, ['INVBNK'])).rejects.toThrow('changed')
    const h = holder(consented())
    await expect(scanInbox(empty, h.current, h.commit, NOW)).rejects.toThrow('changed')
    expect(h.get().settings.lastScanMs).toBe(0)
  })
  it('pages through a full inbox, oldest first, with the sender list every time', async () => {
    const big = Array.from({ length: 4500 }, (_, i) => msg(String(i), 'VM-INVBNK', 'Rs 1 debited', NOW - 4500 + i))
    const { api, calls } = fakeNative(big)
    const got = await readApproved(api, 0, ['INVBNK'])
    expect(new Set(got.map((m) => m.id)).size).toBe(4500)
    expect(calls.length).toBeGreaterThan(1)
    expect(calls.every((c) => c.senders?.join() === 'INVBNK')).toBe(true)
  })
  it('reads nothing with no senders', async () => {
    const { api, calls } = fakeNative()
    expect(await readApproved(api, 0, [])).toEqual([])
    expect(calls).toEqual([])
  })
})

describe('upgrading a V1 install', () => {
  it('keeps all data and reads no text until senders are approved', async () => {
    const loaded = await loadState(v1Db())
    expect(loaded.messages).toHaveLength(2)
    expect(loaded.txns).toEqual([{ ...V1_TXN, refundOf: null, cashKind: null, sharedExpenseId: null, settlementId: null }])
    expect(loaded.settings).toMatchObject(V1_SETTINGS)
    expect(pendingMessages(loaded).map((m) => m.id)).toEqual(['m-2'])
    expect(smsStatus(loaded)).toBe('setup')

    const { api, calls, returned } = fakeNative()
    const h = holder(loaded)
    await scanInbox(api, h.current, h.commit, NOW)
    expect(calls).toEqual([])
    expect(returned).toEqual([])
    expect(h.get()).toBe(loaded)
  })

  it('the existing queue and entries still work before approval', async () => {
    const loaded = await loadState(v1Db())
    const out = logMessage(loaded, 'm-2', { kind: 'expense', categoryId: 'food', note: '', remember: false })
    expect(out.txns).toHaveLength(2)
  })

  it('after approval, reads approved senders only, and does not requeue what it has', async () => {
    const loaded = await loadState(v1Db())
    const { api, calls } = fakeNative()
    const since = NOW - 300 * DAY
    const inbox = await readApproved(api, since, ['INVBNK'])
    const h = holder(confirmIntake(loaded, { startMs: since, approved: ['INVBNK'], declined: ['PIZZAS'] }, inbox, NOW))
    expect(smsStatus(h.get())).toBe('on')
    expect(h.get().txns).toEqual([{ ...V1_TXN, refundOf: null, cashKind: null, sharedExpenseId: null, settlementId: null }])
    expect(h.get().messages.filter((m) => m.nativeId === '101')).toHaveLength(1)
    expect(pendingMessages(h.get()).map((m) => m.nativeId)).toEqual(['100', '201', '202'])
    await scanInbox(api, h.current, h.commit, NOW + 30_000)
    expect(calls.filter((c) => c.method === 'read').every((c) => c.senders?.join() === 'INVBNK')).toBe(true)
    expect(h.get().messages).toHaveLength(4)
  })

  it('reloads what was approved', async () => {
    const db = new MemoryDb()
    const loaded = await loadState(v1Db())
    const confirmed = confirmIntake(loaded, { startMs: NOW, approved: ['INVBNK'], declined: [] }, [], NOW)
    db.rows.set('meta/settings', { collection: 'meta', id: 'settings', json: JSON.stringify(confirmed.settings) })
    expect(smsStatus(await loadState(db))).toBe('on')
  })
})

describe('replacing from a backup', () => {
  it('reads nothing on a phone with no consent, despite clearing the scan mark', async () => {
    const source = consented()
    const { data } = await openBackup(await createBackup(source, 'invented password', '2026-11-07'), 'invented password')
    const upgraded = await loadState(v1Db())
    const { api, calls } = fakeNative()
    const h = holder(applyReplace(upgraded, data))
    expect(h.get().settings.lastScanMs).toBe(0)
    await scanInbox(api, h.current, h.commit, NOW)
    expect(calls).toEqual([])
  })

  it('with consent, rescans approved senders only', async () => {
    const { data } = await openBackup(await createBackup(consented(), 'invented password', '2026-11-07'), 'invented password')
    const { api, calls } = fakeNative()
    const h = holder(applyReplace(consented({ smsStartMs: NOW - 90 * DAY, lastScanMs: NOW }), data))
    await scanInbox(api, h.current, h.commit, NOW)
    expect(calls.every((c) => c.sinceMs === NOW - 30 * DAY)).toBe(true)
    expect(calls.filter((c) => c.method === 'read').every((c) => c.senders?.join() === 'INVBNK')).toBe(true)
  })
})

describe('the browser stand-in follows the native contract', () => {
  const web = async () => {
    const plugin = new SmsInboxWeb()
    await plugin.requestPermissions()
    return plugin
  }
  it('refuses everything without the permission, and never asks for it', async () => {
    const plugin = new SmsInboxWeb()
    await expect(plugin.listSenders({ sinceMs: 0 })).rejects.toThrow('permission')
    await expect(plugin.read({ sinceMs: 0, limit: 10, senders: ['HDFCBK'] })).rejects.toThrow('permission')
    expect((await plugin.checkPermissions()).sms).toBe('prompt')
  })
  it('lists names and counts, with no text and no personal numbers', async () => {
    const { senders } = await (await web()).listSenders({ sinceMs: 0 })
    expect(senders.find((x) => x.name === 'HDFCBK')?.count).toBe(4)
    expect(senders.every((x) => Object.keys(x).sort().join() === 'count,name')).toBe(true)
    expect(senders.some((x) => /\d{10}/.test(x.name))).toBe(false)
  })
  it('reads approved senders only, whatever their prefix', async () => {
    const { messages } = await (await web()).read({ sinceMs: 0, limit: 100, senders: ['HDFCBK'] })
    expect(messages.map((m) => m.address).sort()).toEqual(['AD-HDFCBK-S', 'VM-HDFCBK', 'VM-HDFCBK', 'VM-HDFCBK'])
  })
  const flood = (run: (inbox: InboxMessage[]) => Promise<void>) => async () => {
    const inbox = (globalThis as unknown as { kaasuInbox: InboxMessage[] }).kaasuInbox
    const size = inbox.length
    const dates = inbox.map((m) => m.date)
    inbox.forEach((m, i) => { m.date = NOW - (i + 1) * DAY })
    for (let i = 0; i < MAX_SENDERS + 20; i++) inbox.push(msg(`f${i}`, `VM-FLOOD${i}`, 'invented promo', NOW + i + 1))
    try {
      await run(inbox)
    } finally {
      inbox.length = size
      inbox.forEach((m, i) => { m.date = dates[i]! })
    }
  }
  it('keeps the newest names past the cap, and says it cut the list', flood(async () => {
    const { senders, truncated } = await (await web()).listSenders({ sinceMs: 0 })
    expect(truncated).toBe(true)
    expect(senders).toHaveLength(MAX_SENDERS)
    expect(senders.map((x) => x.name)).toContain(`FLOOD${MAX_SENDERS + 19}`)
    expect(senders.map((x) => x.name)).not.toContain('HDFCBK')
  }))
  it('counts known names without using up the cap', flood(async () => {
    const { senders } = await (await web()).listSenders({ sinceMs: 0, known: ['HDFCBK'] })
    expect(senders).toHaveLength(MAX_SENDERS + 1)
    expect(senders.find((x) => x.name === 'HDFCBK')?.count).toBe(4)
  }))
  it('finds a rare sender behind a flood', flood(async () => {
    expect(await (await web()).listSenders({ sinceMs: 0, contains: 'HDFC' })).toEqual({ senders: [{ name: 'HDFCBK', count: 4 }], truncated: false })
  }))
  it.each([['bad search', { sinceMs: 0, contains: '%' }], ['bad known', { sinceMs: 0, known: ['VM-X'] }]])('listing refuses %s', async (_name, options) => {
    await expect((await web()).listSenders(options as never)).rejects.toThrow()
  })
  it('says more when a page reaches the limit in matches', async () => {
    const plugin = await web()
    expect((await plugin.read({ sinceMs: 0, limit: 1, senders: ['HDFCBK'] })).more).toBe(true)
    expect((await plugin.read({ sinceMs: 0, limit: 100, senders: ['HDFCBK'] })).more).toBe(false)
  })
  it.each([
    ['no list', { sinceMs: 0, limit: 10 }],
    ['an empty list', { sinceMs: 0, limit: 10, senders: [] }],
    ['a personal number', { sinceMs: 0, limit: 10, senders: ['919800000000'] }],
    ['a raw header', { sinceMs: 0, limit: 10, senders: ['VM-HDFCBK'] }],
    ['a bad limit', { sinceMs: 0, limit: 0, senders: ['HDFCBK'] }],
    ['a bad date', { sinceMs: -1, limit: 10, senders: ['HDFCBK'] }],
  ])('refuses %s', async (_name, options) => {
    await expect((await web()).read(options as never)).rejects.toThrow()
  })
})
