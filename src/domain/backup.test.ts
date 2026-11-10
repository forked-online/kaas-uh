import { describe, expect, it } from 'vitest'
import { applyMerge, applyReplace, createBackup, mergePlan, openBackup, toCsv, type BackupData } from './backup'
import { addDebt, addManualTxn, debtLeft, emptyState, ingestInbox, logMessage, recordRepayment } from './ledger'
import { MAX_DISMISSALS } from './subscriptions'
import type { AppState, SubscriptionDismissal } from './types'

const TODAY = '2026-11-07'
const PW = 'correct horse'
const seeded = (): AppState => {
  let s = addManualTxn(emptyState(), { type: 'out', amount: 500, categoryId: 'food', payee: 'Tea', note: '', date: TODAY })
  s = addDebt(s, { person: 'Arun', amount: 1000, note: 'bike', date: TODAY, askOn: TODAY })
  return ingestInbox(s, [{ id: '1', address: 'VM-BANK', body: 'Rs 50 debited from a/c 1234 to a@b. UPI Ref 631188200451', date: 1 }], 1000).state
}
const encryptRaw = async (payload: unknown, pw = PW) => {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']),
    { name: 'AES-GCM', length: 256 }, false, ['encrypt'],
  )
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(payload)))
  const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer)))
  return JSON.stringify({ app: 'kaasu', v: 1, created: TODAY, iter: 100000, salt: b64(salt), iv: b64(iv), data: b64(data) })
}
const payloadOf = (s: AppState) => ({ txns: s.txns, subs: s.subs, debts: s.debts, messages: s.messages, categories: s.categories, rules: s.rules })
const dismissal = (n: number): SubscriptionDismissal => ({ id: `dismiss-${n}`, key: `inventedpayee${n}`, name: `Invented Payee ${n}`, amount: 1000, cycle: 'Monthly', dismissedAt: TODAY })
const backupOf = (s: AppState): BackupData => ({
  txns: s.txns, subs: s.subs, debts: s.debts, messages: s.messages, categories: s.categories,
  payeeAliases: s.payeeAliases, bills: s.bills, subDismissals: s.subDismissals, people: s.people, groups: s.groups, events: s.events, sharedExpenses: s.sharedExpenses, settlements: s.settlements, rules: s.rules,
})

describe('backup', () => {
  it('round-trips and hides the contents', async () => {
    const s = seeded()
    const file = await createBackup(s, PW, TODAY)
    expect(file).not.toMatch(/Arun|debited/)
    const opened = await openBackup(file, PW)
    expect(opened.created).toBe(TODAY)
    expect(opened.data).toEqual({ ...payloadOf(s), payeeAliases: s.payeeAliases, bills: s.bills, subDismissals: s.subDismissals, people: s.people, groups: s.groups, events: s.events, sharedExpenses: s.sharedExpenses, settlements: s.settlements })
  })

  it('round-trips settlements and lets one differing settlement use the backup version', async () => {
    const people = [
      { id: 'person-a', name: 'Invented Arun', phone: null, archivedAt: null },
      { id: 'person-b', name: 'Invented Bala', phone: null, archivedAt: null },
    ]
    const base: AppState = {
      ...emptyState(), people,
      groups: [{ id: 'group-a', name: 'Invented Trip', memberIds: people.map((p) => p.id), archivedAt: null }],
      settlements: [{ id: 'settlement-a', groupId: 'group-a', eventId: null, from: 'person-a', to: 'person-b', amount: 500, date: TODAY, note: 'invented', txnId: null, messageId: null }],
    }
    const { data } = await openBackup(await createBackup(base, PW, TODAY), PW)
    expect(data.settlements).toEqual(base.settlements)
    const theirs: BackupData = { ...backupOf(base), settlements: [{ ...base.settlements[0]!, amount: 700 }] }
    const plan = mergePlan(base, theirs)
    expect(plan.differences.map((x) => x.key)).toContain('settlements/settlement-a')
    expect(applyMerge(base, plan, theirs).settlements[0]?.amount).toBe(500)
    expect(applyMerge(base, plan, theirs, ['settlements/settlement-a']).settlements[0]?.amount).toBe(700)
  })

  it('rejects a settlement linked to a person or group the backup does not contain', async () => {
    const state = {
      ...emptyState(),
      settlements: [{ id: 'settlement-a', groupId: 'group-missing', eventId: null, from: 'person-missing', to: 'me', amount: 500, date: TODAY, note: '', txnId: 'txn-missing', messageId: null }],
    } as unknown as AppState
    await expect(openBackup(await createBackup(state, PW, TODAY), PW)).rejects.toThrow('invalid data')
  })

  it.each([
    ['hello', 'not a Kaasu backup'],
    ['{"app":"other"}', 'not a Kaasu backup'],
    ['{"app":"kaasu","v":9}', 'newer version'],
    ['{"app":"kaasu","v":1,"iter":99999999,"salt":"","iv":"","data":""}', 'damaged'],
  ])('rejects %s', async (text, message) => {
    await expect(openBackup(text, PW)).rejects.toThrow(message)
  })

  it('rejects a wrong password and a tampered file', async () => {
    const file = await createBackup(seeded(), PW, TODAY)
    await expect(openBackup(file, 'wrong')).rejects.toThrow('Wrong password')
    const o = JSON.parse(file) as { data: string }
    const tampered = JSON.stringify({ ...o, data: (o.data[10] === 'A' ? 'B' : 'A').padStart(11, o.data.slice(0, 10)) + o.data.slice(11) })
    await expect(openBackup(tampered, PW)).rejects.toThrow('Wrong password')
  })

  it('rejects an oversized file before parsing', async () => {
    await expect(openBackup('x'.repeat(50 * 1024 * 1024 + 1), PW)).rejects.toThrow('larger')
  })

  it.each([
    ['non-integer amount', (p: ReturnType<typeof payloadOf>) => { p.txns[0]!.amount = 1.5 }],
    ['bad date', (p: ReturnType<typeof payloadOf>) => { p.txns[0]!.date = 'yesterday' }],
    ['script-like colour', (p: ReturnType<typeof payloadOf>) => { p.categories[0]!.color = 'red;}</style>' }],
    ['debt link to nothing', (p: ReturnType<typeof payloadOf>) => { p.debts.length = 0 }],
    ['bad status', (p: ReturnType<typeof payloadOf>) => { (p.messages[0] as { status: string }).status = 'hacked' }],
    ['repeated id', (p: ReturnType<typeof payloadOf>) => { p.txns.push(p.txns[0]!) }],
  ])('rejects decrypted data with %s', async (_name, spoil) => {
    const p = structuredClone(payloadOf(seeded()))
    spoil(p)
    await expect(openBackup(await encryptRaw(p), PW)).rejects.toThrow('invalid data')
  })
})

describe('restore', () => {
  it('merging the same data adds nothing', async () => {
    const s = seeded()
    const { data } = await openBackup(await createBackup(s, PW, TODAY), PW)
    const plan = mergePlan(s, data)
    expect(plan.conflicts).toBe(0)
    expect(applyMerge(s, plan, data)).toEqual(s)
  })

  it('merge adds what is missing, keeps the phone version and skips same-ref messages', async () => {
    const s = seeded()
    const { data } = await openBackup(await createBackup(s, PW, TODAY), PW)
    const phone = { ...s, txns: [{ ...s.txns[0]!, note: 'edited' }], messages: s.messages.map((m) => ({ ...m, id: 'other' })) }
    const plan = mergePlan(phone, data)
    const merged = applyMerge(phone, plan, data)
    expect(plan.conflicts).toBe(0 + 1)
    expect(merged.txns.find((t) => t.id === s.txns[0]!.id)?.note).toBe('edited')
    expect(merged.txns).toHaveLength(2)
    expect(merged.messages).toHaveLength(1)
  })

  it('does not bring back entries for a message that this phone already rescanned', async () => {
    let s = ingestInbox(emptyState(), [{ id: '1', address: 'VM-BANK', body: 'Rs 50 debited from a/c 1234 to a@b. UPI Ref 631188200451', date: 1 }], 1000).state
    s = logMessage(s, s.messages[0]!.id, { kind: 'expense', categoryId: 'food', note: '', remember: false })
    const { data } = await openBackup(await createBackup(s, PW, TODAY), PW)
    const reinstalled = ingestInbox(emptyState(), [{ id: '9', address: 'VM-BANK', body: 'Rs 50 debited from a/c 1234 to a@b. UPI Ref 631188200451', date: 1 }], 1000).state
    const plan = mergePlan(reinstalled, data)
    const merged = applyMerge(reinstalled, plan, data)
    expect(merged.messages).toHaveLength(1)
    expect(merged.txns).toHaveLength(1)
    expect(merged.txns[0]!.messageId).toBe(merged.messages[0]!.id)
    expect(merged.messages[0]!.status).toBe('logged')
  })

  it('keeps a debt balanced when the phone version of that debt wins', async () => {
    const s = seeded()
    const { data } = await openBackup(await createBackup(recordRepayment(s, s.debts[0]!.id, 100, TODAY), PW, TODAY), PW)
    const merged = applyMerge(s, mergePlan(s, data), data)
    expect(merged.txns.filter((t) => t.categoryId === 'repay')).toHaveLength(0)
    expect(debtLeft(merged.debts[0]!)).toBe(1000)
  })

  it('adds a rule whose name matches an Object prototype key', () => {
    const s = emptyState()
    const data = { txns: [], subs: [], debts: [], messages: [], categories: [], payeeAliases: [], bills: [], subDismissals: [], people: [], groups: [], events: [], sharedExpenses: [], settlements: [], rules: { constructor: 'food' } as Record<string, string> }
    expect(Object.keys(applyMerge(s, mergePlan(s, data), data).rules)).toEqual(['constructor'])
  })

  it('replace swaps data and rescans so newer messages are not lost', async () => {
    const s = seeded()
    const { data } = await openBackup(await createBackup(s, PW, TODAY), PW)
    const out = applyReplace(emptyState(), data)
    expect(out.txns).toEqual(s.txns)
    expect(out.settings.lastScanMs).toBe(0)
  })

  it('caps incoming subscription dismissals and still imports the rest of the backup', async () => {
    const local = { ...emptyState(), subDismissals: Array.from({ length: MAX_DISMISSALS }, (_, i) => dismissal(i)) }
    const spent = addManualTxn(emptyState(), { type: 'out', amount: 100, categoryId: 'food', payee: 'Invented Shop', note: '', date: TODAY })
    const incoming = { ...spent, subDismissals: Array.from({ length: 5 }, (_, i) => dismissal(100 + i)) }
    const data = backupOf(incoming)
    const plan = mergePlan(local, data)
    expect(plan.subDismissals).toEqual([])
    expect(plan.conflicts).toBe(5)
    expect(plan.txns).toHaveLength(1)

    const merged = applyMerge(local, plan, data)
    expect(merged.subDismissals).toHaveLength(MAX_DISMISSALS)
    expect(merged.txns).toHaveLength(1)
    const { data: reopened } = await openBackup(await createBackup(merged, PW, TODAY), PW)
    expect(reopened.subDismissals).toEqual(merged.subDismissals)
    expect(reopened.txns).toEqual(merged.txns)
  })

  it('keeps the phone dismissal when an incoming key repeats, and still imports the rest', async () => {
    const phone = dismissal(0)
    const local = { ...emptyState(), subDismissals: [phone] }
    const spent = addManualTxn(emptyState(), { type: 'out', amount: 100, categoryId: 'food', payee: 'Invented Shop', note: '', date: TODAY })
    const incoming = { ...spent, subDismissals: [{ ...dismissal(1), key: phone.key }] }
    const data = backupOf(incoming)
    const plan = mergePlan(local, data)
    expect(plan.subDismissals).toEqual([])
    expect(plan.conflicts).toBe(1)
    expect(plan.txns).toHaveLength(1)

    const merged = applyMerge(local, plan, data)
    expect(merged.subDismissals).toEqual([phone])
    expect(merged.txns).toHaveLength(1)
    const { data: reopened } = await openBackup(await createBackup(merged, PW, TODAY), PW)
    expect(reopened.subDismissals).toEqual([phone])
    expect(reopened.txns).toEqual(merged.txns)
  })
})

describe('toCsv', () => {
  it('formats rupees, quotes commas and neutralises formulas', () => {
    const s = addManualTxn(emptyState(), { type: 'out', amount: 12345, categoryId: 'food', payee: '=HYPERLINK("x")', note: 'a,b', date: TODAY })
    const [head, row] = toCsv(s).split('\r\n')
    expect(head).toBe('Date,Type,Amount,Category,Payee,Note,Source')
    expect(row).toBe(`${TODAY},Money out,123.45,Food & tea,"'=HYPERLINK(""x"")","a,b",Manual`)
  })
})
