import { describe, expect, it } from 'vitest'
import { applyMerge, applyReplace, createBackup, mergePlan, openBackup } from '../domain/backup'
import { emptyState } from '../domain/ledger'
import { BACKUP_LIST_NAMES, BACKUP_META_NAMES, COLLECTIONS, LIST_NAMES, META_NAMES, schemaVersion, type Migration, type Row } from '../domain/schema'
import type { AppState, Txn } from '../domain/types'
import { diffState, loadState, MemoryDb, rowsToState, stateToRows, type Db, type Diff } from './persist'

const PW = 'invented password'
const TODAY = '2026-11-07'

// Frozen shape of what V1 wrote. All values are invented. Never regenerate these from current code.
const V1_TXN = { id: 't-1', type: 'out', amount: 12500, categoryId: 'food', payee: 'Invented Tea Stall', note: 'chai', date: '2026-01-15', source: 'sms', messageId: 'm-1' }
const V1_SUB = { id: 's-1', name: 'Invented Stream', amount: 19900, cycle: 'Monthly', next: '2026-02-01', anchorDay: 1, categoryId: 'food', match: 'inventedstream', active: true }
const V1_DEBT = { id: 'd-1', person: 'Invented Friend', match: 'inventedfriend', note: 'lunch', nextAsk: '2026-02-10', events: [{ kind: 'lent', date: '2026-01-10', amount: 50000 }] }
const V1_MESSAGE = { id: 'm-1', nativeId: '101', from: 'XX-FAKEBK', body: 'Rs 125 debited from a/c XX0000 to fake@upi', receivedAt: 1768435200000, status: 'logged', amount: 12500, type: 'out', ref: '000000000001', account: '0000', payee: 'fake' }
const V1_CATEGORY = { id: 'custom-1', name: 'Invented Pets', color: '#112233', kind: 'out', budget: 0 }
const V1_RULES = { inventedteastall: 'food' }
const V1_SETTINGS = { lastScanMs: 1768435200000, lastScanSkipped: 3, lastBackupDate: '2026-01-14', onboarded: true, smsEnabled: true }
const row = (collection: string, value: { id: string }): Row => ({ collection, id: value.id, json: JSON.stringify(value) })
const v1Rows = (): Row[] => [
  row('txns', V1_TXN),
  row('subs', V1_SUB),
  row('debts', V1_DEBT),
  row('messages', V1_MESSAGE),
  row('categories', V1_CATEGORY),
  { collection: 'meta', id: 'rules', json: JSON.stringify(V1_RULES) },
  { collection: 'meta', id: 'settings', json: JSON.stringify(V1_SETTINGS) },
]
const v1State = () => ({
  ...emptyState(),
  txns: [V1_TXN], subs: [V1_SUB], debts: [V1_DEBT], messages: [V1_MESSAGE],
  categories: [...emptyState().categories, V1_CATEGORY],
  rules: V1_RULES,
  // Saved settings merge over today's defaults. V1_SETTINGS itself stays frozen.
  settings: { ...emptyState().settings, ...V1_SETTINGS },
})
const v1Payload = () => ({ txns: [V1_TXN], subs: [V1_SUB], debts: [V1_DEBT], messages: [V1_MESSAGE], categories: [V1_CATEGORY], rules: V1_RULES })
const migratedTxn = { ...V1_TXN, refundOf: null, cashKind: null, sharedExpenseId: null, settlementId: null }
// Schema 7 gives each debt a person. Only `personId` is added to the debt.
const migratedDebt = { ...V1_DEBT, personId: 'person-1' }
const migratedPerson = { id: 'person-1', name: 'Invented Friend', phone: null, archivedAt: null }
const migratedState = () => ({ ...v1State(), txns: [migratedTxn], debts: [migratedDebt], people: [migratedPerson] })

const dbWith = (rows: Row[]) => {
  const db = new MemoryDb()
  for (const r of rows) db.rows.set(`${r.collection}/${r.id}`, r)
  return db
}
const spied = (db: Db) => {
  const applied: Diff[] = []
  const spy: Db = {
    load: () => db.load(),
    apply: (diff) => {
      applied.push(diff)
      return db.apply(diff)
    },
  }
  return { spy, applied }
}
const stamp = (version: number | string): Row => ({ collection: 'meta', id: 'schemaVersion', json: String(version) })
const noteAll = (suffix: string): Migration => (rows) =>
  rows.map((r) => (r.collection === 'txns' ? { ...r, json: JSON.stringify({ ...(JSON.parse(r.json) as object), note: (JSON.parse(r.json) as { note: string }).note + suffix }) } : r))

const encrypt = async (plain: string, header: Record<string, unknown>) => {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    await crypto.subtle.importKey('raw', new TextEncoder().encode(PW), 'PBKDF2', false, ['deriveKey']),
    { name: 'AES-GCM', length: 256 }, false, ['encrypt'],
  )
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plain))
  const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer)))
  return JSON.stringify({ app: 'kaasu', created: TODAY, iter: 100000, salt: b64(salt), iv: b64(iv), data: b64(data), ...header })
}
const v1File = (payload: unknown = v1Payload()) => encrypt(JSON.stringify(payload), { v: 1 })
const v2File = (payload: unknown) => encrypt(JSON.stringify(payload), { v: 2 })

// A state with something in every collection. A new collection fails 'has a test fixture' below until it is added here.
const everything = () => ({
  ...v1State(),
  payeeAliases: [{ id: 'alias-1', name: 'Invented Tea Stall', alias: 'Invented Tea' }],
  bills: [{ id: 'bill-1', nativeId: '102', sender: 'FAKEBK', amount: 12500, dueDate: '2026-02-01', account: '0000', status: 'active', receivedAt: 1768435200000, updatedAt: 1768435200000 }],
  subDismissals: [{ id: 'dismiss-1', key: 'inventedmusic', name: 'Invented Music', amount: 19900, cycle: 'Monthly', dismissedAt: '2026-01-20' }],
  debts: [{ ...V1_DEBT, personId: 'person-1' }],
  people: [{ id: 'person-1', name: 'Invented Friend', phone: '+00 1234', archivedAt: null }],
  groups: [{ id: 'group-1', name: 'Invented Diwali', memberIds: ['person-1'], archivedAt: null }],
  events: [{ id: 'event-1', groupId: 'group-1', name: 'Invented Dinner', memberIds: ['person-1'], startDate: '2026-01-10', endDate: '2026-01-12', budget: 500000, simplify: true, archivedAt: null }],
  // The V1 entry becomes the user's share, so no extra entry changes counts elsewhere. Only the user is in the split,
  // so tests that leave people out of a merge still keep the entry. Splits with people are tested in 'shared expenses'.
  txns: [{ ...V1_TXN, sharedExpenseId: 'shared-1' }],
  sharedExpenses: [{ id: 'shared-1', eventId: 'event-1', paidBy: 'me', total: 12500, date: '2026-01-15', payee: 'Invented Tea Stall', note: '', method: 'equal', shares: [{ who: 'me', amount: 12500 }], txnId: 't-1', messageId: 'm-1' }],
}) as AppState

describe('one definition covers every collection', () => {
  it('names every AppState key', () => {
    expect(Object.keys(COLLECTIONS).sort()).toEqual(Object.keys(emptyState()).sort())
  })

  it('has a test fixture with data in every collection', () => {
    const s = everything()
    s.people = [...s.people, { id: 'person-2', name: 'Invented Guest', phone: null, archivedAt: null }]
    s.settlements = [{ id: 'settlement-1', groupId: 'group-1', eventId: null, from: 'person-1', to: 'person-2', amount: 500, date: TODAY, note: '', txnId: null, messageId: null }]
    for (const name of LIST_NAMES) expect(s[name].length, name).toBeGreaterThan(0)
    for (const name of META_NAMES) expect(Object.keys(s[name]).length, name).toBeGreaterThan(0)
  })

  it('never claims a collection from a schema that does not exist yet', () => {
    for (const def of Object.values(COLLECTIONS)) expect(def.since).toBeLessThanOrEqual(schemaVersion())
  })

  it('persists every collection', () => {
    const s = everything()
    expect(rowsToState(stateToRows(s))).toEqual(s)
  })

  it('diffs every collection', () => {
    const s = everything()
    s.people = [...s.people, { id: 'person-2', name: 'Invented Guest', phone: null, archivedAt: null }]
    s.settlements = [{ id: 'settlement-1', groupId: 'group-1', eventId: null, from: 'person-1', to: 'person-2', amount: 500, date: TODAY, note: '', txnId: null, messageId: null }]
    const diff = diffState(emptyState(), s)
    for (const name of LIST_NAMES) expect(diff.puts.some((r) => r.collection === name), name).toBe(true)
    for (const name of META_NAMES) expect(diff.puts.some((r) => r.collection === 'meta' && r.id === name), name).toBe(true)
  })

  it('backs up, merges and replaces every backed-up collection', async () => {
    const s = everything()
    const { data } = await openBackup(await createBackup(s, PW, TODAY), PW)
    for (const name of [...BACKUP_LIST_NAMES, ...BACKUP_META_NAMES]) expect(data[name], name).toEqual(s[name])
    const blank: AppState = { ...emptyState(), categories: [] }
    const plan = mergePlan(blank, data)
    const merged = applyMerge(blank, plan, data)
    const replaced = applyReplace(blank, data)
    for (const name of BACKUP_LIST_NAMES) {
      expect(plan[name], name).toEqual(s[name])
      expect(merged[name], name).toEqual(s[name])
      expect(replaced[name], name).toEqual(s[name])
    }
    for (const name of BACKUP_META_NAMES) {
      expect(merged[name], name).toEqual(s[name])
      expect(replaced[name], name).toEqual(s[name])
    }
  })

  it('merge notices a new item in every backed-up list on its own', () => {
    const data = { ...v1Payload(), payeeAliases: everything().payeeAliases, bills: everything().bills, subDismissals: everything().subDismissals, people: [...everything().people, { id: 'person-2', name: 'Invented Guest', phone: null, archivedAt: null }],
      // On its own, a group or event can't keep links to people or a group the single list leaves out.
      groups: everything().groups.map((g) => ({ ...g, memberIds: [] })), events: everything().events.map((e) => ({ ...e, groupId: null, memberIds: [] })),
      sharedExpenses: [{ id: 'shared-only', eventId: 'event-1', paidBy: 'me', total: 12500, date: '2026-01-15', payee: 'Invented Tea Stall', note: '', method: 'equal', shares: [{ who: 'person-1', amount: 12500 }], txnId: null, messageId: null }],
      settlements: [{ id: 'settlement-1', groupId: 'group-1', eventId: null, from: 'person-1', to: 'person-2', amount: 500, date: TODAY, note: '', txnId: null, messageId: null }] } as unknown as Parameters<typeof mergePlan>[1]
    const blank: AppState = { ...emptyState(), categories: [] }
    for (const name of BACKUP_LIST_NAMES) {
      const dependencies = name === 'sharedExpenses' ? { people: data.people, events: data.events } : name === 'settlements' ? { people: data.people, groups: data.groups } : {}
      const only = { txns: [], subs: [], debts: [], messages: [], categories: [], payeeAliases: [], bills: [], subDismissals: [], people: [], groups: [], events: [], sharedExpenses: [], settlements: [], rules: {}, ...dependencies, [name]: data[name] } as typeof data
      expect(applyMerge(blank, mergePlan(blank, only), only)[name], name).toEqual(data[name])
    }
  })

  it('keeps settings out of backups', async () => {
    const { data } = await openBackup(await createBackup(everything(), PW, TODAY), PW)
    expect(data).not.toHaveProperty('settings')
    expect(data).not.toHaveProperty('schema')
    const replaced = applyReplace(emptyState(), data)
    expect(replaced.settings).toEqual(emptyState().settings)
  })
})

describe('loading stored rows', () => {
  it('loads a V1 database with no data loss, then stamps it atomically', async () => {
    const db = dbWith(v1Rows())
    const { spy, applied } = spied(db)
    expect(await loadState(spy)).toEqual(migratedState())
    expect(applied).toEqual([{ puts: [row('txns', migratedTxn), row('debts', migratedDebt), row('people', migratedPerson), stamp(schemaVersion())], deletes: [] }])
    expect([...db.rows.values()]).toEqual([row('txns', migratedTxn), row('subs', V1_SUB), row('debts', migratedDebt), ...v1Rows().slice(3), row('people', migratedPerson), stamp(schemaVersion())])
  })

  it('loads a schema 5 database with the new suggestion list empty', async () => {
    const loaded = await loadState(dbWith([...v1Rows(), stamp(5)]))
    expect(loaded.subDismissals).toEqual([])
    expect(loaded.subs).toEqual([V1_SUB])
  })

  it('keeps the V1 merge of partial categories', async () => {
    const edited = { ...emptyState().categories.find((c) => c.id === 'food')!, budget: 500 }
    const loaded = await loadState(dbWith([row('categories', edited)]))
    expect(loaded.categories).toHaveLength(emptyState().categories.length)
    expect(loaded.categories.find((c) => c.id === 'food')?.budget).toBe(500)
  })

  it('fills new settings fields from the defaults', async () => {
    const loaded = await loadState(dbWith([{ collection: 'meta', id: 'settings', json: '{"onboarded":true}' }]))
    expect(loaded.settings).toEqual({ ...emptyState().settings, onboarded: true })
  })

  it('writes nothing on a second load', async () => {
    const db = dbWith(v1Rows())
    await loadState(db)
    const { spy, applied } = spied(db)
    expect(await loadState(spy)).toEqual(migratedState())
    expect(applied).toEqual([])
  })

  it('stamps an empty database, so its later rows are never mistaken for V1', async () => {
    const db = new MemoryDb()
    expect(await loadState(db)).toEqual(emptyState())
    expect([...db.rows.values()]).toEqual([stamp(schemaVersion())])
    await db.apply({ puts: [row('txns', V1_TXN)], deletes: [] })
    expect((await loadState(db)).txns[0]?.note).toBe('chai')
    expect(db.rows.get('meta/schemaVersion')?.json).toBe(String(schemaVersion()))
  })

  it('leaves unknown rows alone', async () => {
    const stranger: Row = { collection: 'somethingElse', id: 'x', json: 'not even json' }
    const db = dbWith([...v1Rows(), stranger])
    await loadState(db)
    expect(db.rows.get('somethingElse/x')).toEqual(stranger)
  })

  it('refuses a database from a newer version and writes nothing', async () => {
    const rows = [...v1Rows(), stamp(schemaVersion() + 1)]
    const db = dbWith(rows)
    const { spy, applied } = spied(db)
    await expect(loadState(spy)).rejects.toThrow('newer version')
    expect(applied).toEqual([])
    expect([...db.rows.values()]).toEqual(rows)
  })

  it.each(['"1"', 'null', '1.5', '0', '-1', '{bad', '', '1e3', '99999999999999999999'])('refuses a damaged version %j and writes nothing', async (version) => {
    const rows = [...v1Rows(), stamp(version)]
    const db = dbWith(rows)
    const { spy, applied } = spied(db)
    await expect(loadState(spy)).rejects.toThrow('damaged')
    expect(applied).toEqual([])
    expect([...db.rows.values()]).toEqual(rows)
  })

  it('runs only the migrations after the stored version, in order, in one write', async () => {
    const db = dbWith([...v1Rows(), stamp(2)])
    const { spy, applied } = spied(db)
    const loaded = await loadState(spy, [noteAll('-skipped'), noteAll('-a'), noteAll('-b')])
    expect(loaded.txns[0]?.note).toBe('chai-a-b')
    expect(applied).toHaveLength(1)
    expect(applied[0]?.puts.map((r) => `${r.collection}/${r.id}`).sort()).toEqual(['meta/schemaVersion', 'txns/t-1'])
    expect(db.rows.get('meta/schemaVersion')?.json).toBe('4')
  })

  it('persists a migrated V1 database, including rows a migration removed', async () => {
    const db = dbWith(v1Rows())
    const dropSubs: Migration = (rows) => rows.filter((r) => r.collection !== 'subs')
    const loaded = await loadState(db, [dropSubs])
    expect(loaded.subs).toEqual([])
    expect(db.rows.has('subs/s-1')).toBe(false)
    expect(rowsToState(await db.load())).toEqual(loaded)
  })

  it('sees the change even when a migration edits rows in place', async () => {
    const db = dbWith(v1Rows())
    const { spy, applied } = spied(db)
    const inPlace: Migration = (rows) => {
      for (const r of rows) if (r.collection === 'txns') r.json = JSON.stringify({ ...V1_TXN, note: 'edited' })
      return rows
    }
    expect((await loadState(spy, [inPlace])).txns[0]?.note).toBe('edited')
    expect(applied[0]?.puts.map((r) => r.id)).toContain('t-1')
  })

  it('leaves the rows untouched when a migration fails', async () => {
    const db = dbWith(v1Rows())
    const { spy, applied } = spied(db)
    const boom: Migration = () => {
      throw new Error('migration failed')
    }
    await expect(loadState(spy, [noteAll('!'), boom])).rejects.toThrow('migration failed')
    expect(applied).toEqual([])
    expect([...db.rows.values()]).toEqual(v1Rows())
  })

  it('reports a failed write, leaves the rows untouched, and succeeds on the next open', async () => {
    const db = dbWith(v1Rows())
    db.fail = true
    await expect(loadState(db)).rejects.toThrow('write failed')
    expect([...db.rows.values()]).toEqual(v1Rows())
    db.fail = false
    expect(await loadState(db)).toEqual(migratedState())
  })

  it('still opens the data when only the version stamp cannot be written, and reports it', async () => {
    const db = dbWith(v1Rows())
    db.fail = true
    const reported: unknown[] = []
    expect(await loadState(db, [], (cause) => reported.push(cause))).toEqual(v1State())
    expect(reported).toHaveLength(1)
    expect([...db.rows.values()]).toEqual(v1Rows())
  })

  it('never opens the data when a real migration cannot be written', async () => {
    const db = dbWith(v1Rows())
    db.fail = true
    const reported: unknown[] = []
    await expect(loadState(db, [noteAll('!')], (cause) => reported.push(cause))).rejects.toThrow('write failed')
    expect(reported).toEqual([])
  })

  it.each([
    ['invalid JSON', { collection: 'txns', id: 't-2', json: '{"body":"private text' }],
    ['null', { collection: 'txns', id: 't-2', json: 'null' }],
    ['an array', { collection: 'txns', id: 't-2', json: '[]' }],
    ['a number', { collection: 'subs', id: 's-2', json: '5' }],
    ['a mismatched id', { collection: 'debts', id: 'd-2', json: '{"id":"other"}' }],
    ['null rules', { collection: 'meta', id: 'rules', json: 'null' }],
    ['array settings', { collection: 'meta', id: 'settings', json: '[]' }],
  ])('refuses a stored row that is %s, without stamping', async (_name, bad) => {
    const rows = [...v1Rows().filter((r) => !(r.collection === bad.collection && r.id === bad.id)), bad]
    const db = dbWith(rows)
    const { spy, applied } = spied(db)
    const error = await loadState(spy).then(() => null, (cause: unknown) => cause as Error)
    expect(error?.message).toMatch(/damaged/)
    expect(error?.message).not.toContain('private text')
    expect(applied).toEqual([])
  })
})

describe('backup versions', () => {
  it('writes v2', async () => {
    expect((JSON.parse(await createBackup(emptyState(), PW, TODAY)) as { v: number }).v).toBe(2)
  })

  it('opens a V1 backup file with no data loss', async () => {
    const opened = await openBackup(await v1File(), PW)
    expect(opened.created).toBe(TODAY)
    expect(opened.data).toEqual({ ...v1Payload(), txns: [migratedTxn], debts: [migratedDebt], payeeAliases: [], bills: [], subDismissals: [], people: [migratedPerson], groups: [], events: [], sharedExpenses: [], settlements: [] })
  })

  it('starts the subscription suggestion list empty for a V1 or schema 5 backup', async () => {
    expect((await openBackup(await v1File(), PW)).data.subDismissals).toEqual([])
    expect((await openBackup(await v2File({ ...v1Payload(), payeeAliases: [], bills: [], schema: 5 }), PW)).data.subDismissals).toEqual([])
  })

  it('merges and replaces a V1 backup file', async () => {
    const { data } = await openBackup(await v1File(), PW)
    const merged = applyMerge(emptyState(), mergePlan(emptyState(), data), data)
    expect(merged.txns).toEqual([migratedTxn])
    expect(merged.rules).toEqual(V1_RULES)
    expect(merged.categories.at(-1)).toEqual(V1_CATEGORY)
    const replaced = applyReplace(emptyState(), data)
    expect(replaced.subs).toEqual([V1_SUB])
    expect(replaced.settings.lastScanMs).toBe(0)
  })

  it('runs migrations on a V1 backup file', async () => {
    const { data } = await openBackup(await v1File(), PW, [noteAll('-a'), noteAll('-b')])
    expect(data.txns[0]?.note).toBe('chai-a-b')
    expect(data.subs).toEqual([V1_SUB])
    expect(data.rules).toEqual(V1_RULES)
  })

  it('runs only later migrations on a v2 file, which records its schema', async () => {
    const file = await v2File({ ...v1Payload(), schema: 1 })
    const { data } = await openBackup(file, PW, [noteAll('-a')])
    expect(data.txns[0]?.note).toBe('chai-a')
    const second = await v2File({ ...v1Payload(), schema: 2 })
    expect((await openBackup(second, PW, [noteAll('-skipped'), noteAll('-b')])).data.txns[0]?.note).toBe('chai-b')
  })

  it('still validates what a migration produced', async () => {
    const spoil: Migration = (rows) => rows.map((r) => (r.collection === 'txns' ? { ...r, json: JSON.stringify({ ...V1_TXN, amount: 1.5 }) } : r))
    await expect(openBackup(await v1File(), PW, [spoil])).rejects.toThrow('invalid data')
  })

  it('rejects a damaged subscription suggestion', async () => {
    const base = everything()
    const payload = { ...base, schema: schemaVersion(), subDismissals: [{ ...base.subDismissals[0]!, key: '../invented' }] }
    await expect(openBackup(await v2File(payload), PW)).rejects.toThrow('invalid data')
  })

  it('treats a collection newer than the file as empty, but a missing older one as damage', async () => {
    const def = COLLECTIONS.subs as { since: number }
    const { subs: _subs, ...withoutSubs } = v1Payload()
    def.since = 2
    try {
      expect((await openBackup(await v1File(withoutSubs), PW, [(r) => r])).data.subs).toEqual([])
    } finally {
      def.since = 1
    }
    await expect(openBackup(await v1File(withoutSubs), PW, [(r) => r])).rejects.toThrow('missing records')
    await expect(openBackup(await v1File(withoutSubs), PW)).rejects.toThrow('missing records')
  })

  it.each([[3], [99], ['2'], [1.5], [0], [null]])('rejects file version %j with the existing message', async (v) => {
    await expect(openBackup(await encrypt('{}', { v }), PW)).rejects.toThrow('This backup came from a newer version. Update the app and try again.')
  })

  it('rejects a v2 file whose schema is newer than this app', async () => {
    const file = await v2File({ ...v1Payload(), schema: schemaVersion() + 1 })
    await expect(openBackup(file, PW)).rejects.toThrow('This backup came from a newer version. Update the app and try again.')
  })

  it.each([[undefined], ['1'], [1.5], [0], [-1], [null], [1e308]])('rejects a v2 file with schema %j', async (schema) => {
    await expect(openBackup(await v2File({ ...v1Payload(), schema }), PW)).rejects.toThrow('invalid data')
  })

  it.each([['not json at all'], ['null'], ['[]'], ['5'], ['"text"'], ['{}']])('rejects decrypted content %s with a clean message', async (plain) => {
    for (const v of [1, 2]) {
      await expect(openBackup(await encrypt(plain, { v }), PW)).rejects.toThrow(/damaged|invalid data/)
    }
  })

  it('rejects an impossible created date as damage, not a crash', async () => {
    await expect(openBackup(await encrypt(JSON.stringify(v1Payload()), { v: 1, created: '2026-13-45' }), PW)).rejects.toThrow('damaged')
  })

  it('rejects an impossible record date as invalid data, not a crash', async () => {
    const payload = { ...v1Payload(), txns: [{ ...V1_TXN, date: '2026-13-45' }] }
    await expect(openBackup(await v1File(payload), PW)).rejects.toThrow('invalid data')
  })

  it.each([['a string', 'abc'], ['an array', ['a']], ['a number', 5]])('rejects rules that are %s', async (_name, rules) => {
    await expect(openBackup(await v1File({ ...v1Payload(), rules }), PW)).rejects.toThrow('invalid data')
    await expect(openBackup(await v1File({ ...v1Payload(), rules }), PW, [(r) => r])).rejects.toThrow('invalid data')
  })

  it('still opens a V1 file with no rules', async () => {
    const { rules: _rules, ...rest } = v1Payload()
    expect((await openBackup(await v1File(rest), PW)).data.rules).toEqual({})
    expect((await openBackup(await v1File(rest), PW, [(r) => r])).data.rules).toEqual({})
  })

  it.each([
    ['a null item', { ...v1Payload(), txns: [null] }],
    ['an item with no id', { ...v1Payload(), txns: [{ amount: 1 }] }],
    ['a path-like id', { ...v1Payload(), txns: [{ ...V1_TXN, id: '../../x' }] }],
    ['a list that is not a list', { ...v1Payload(), debts: { length: 1 } }],
    ['a repeated id', { ...v1Payload(), txns: [V1_TXN, V1_TXN] }],
  ])('rejects %s, with or without migrations', async (_name, payload) => {
    await expect(openBackup(await v1File(payload), PW)).rejects.toThrow('invalid data')
    await expect(openBackup(await v1File(payload), PW, [(r) => r])).rejects.toThrow('invalid data')
  })

  it('ignores a __proto__ key in a backup', async () => {
    const payload = `{"__proto__":{"polluted":true},${JSON.stringify(v1Payload()).slice(1)}`
    const { data } = await openBackup(await encrypt(payload, { v: 1 }), PW)
    expect(Object.keys(data).sort()).toEqual([...BACKUP_LIST_NAMES, ...BACKUP_META_NAMES].sort())
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined()
  })
})

describe('people and the debt link (schema 7)', () => {
  const debt = (id: string, person: unknown, extra: Record<string, unknown> = {}) => ({ ...V1_DEBT, id, person, ...extra })
  const debtRows = (...debts: { id: string }[]) => debts.map((d) => row('debts', d))
  const loadedPeople = async (rows: Row[]) => {
    const s = await loadState(dbWith(rows))
    return { s, name: (debtId: string) => s.people.find((p) => p.id === s.debts.find((d) => d.id === debtId)?.personId)?.name }
  }

  it('gives every debt in a V1 database a person, and changes nothing else about it', async () => {
    const debts = [debt('d-1', 'Invented Friend'), debt('d-2', '  invented friend '), debt('d-3', 'Arun Invented'), debt('d-4', 'Arun Invented Kumar'), debt('d-5', 'INVENTED FRIEND')]
    const { s } = await loadedPeople([...v1Rows().filter((r) => r.collection !== 'debts'), ...debtRows(...debts)])
    expect(s.people).toEqual([
      { id: 'person-1', name: 'Invented Friend', phone: null, archivedAt: null },
      { id: 'person-2', name: 'Arun Invented', phone: null, archivedAt: null },
      { id: 'person-3', name: 'Arun Invented Kumar', phone: null, archivedAt: null },
    ])
    expect(s.debts).toEqual(debts.map((d, i) => ({ ...d, personId: ['person-1', 'person-1', 'person-2', 'person-3', 'person-1'][i] })))
  })

  it('does the same from a schema 6 database, and keeps a copy first', async () => {
    const db = dbWith([...v1Rows().filter((r) => r.collection !== 'debts'), ...debtRows(debt('d-1', 'Invented Friend'), debt('d-2', 'invented friend')), stamp(6)])
    const reports: unknown[] = []
    const s = await loadState(db, undefined, undefined, { snapshots: db, now: () => 5, onUpgraded: (r) => reports.push(r) })
    expect(s.debts.map((d) => d.personId)).toEqual(['person-1', 'person-1'])
    expect([...db.saved.values()].map((x) => x.info)).toEqual([expect.objectContaining({ reason: 'upgrade', schema: 6 })])
    expect(reports).toEqual([{ from: 6, to: schemaVersion(), at: 5, changed: { txns: 1, debts: 2, people: 1 } }])
  })

  it('names a debt with no name "Someone", and keeps long names within the limit', async () => {
    const { s, name } = await loadedPeople(debtRows(debt('d-1', '  '), debt('d-2', 'x'.repeat(120)), debt('d-3', 7)))
    expect(name('d-1')).toBe('Someone')
    expect(name('d-3')).toBe('Someone')
    expect(name('d-2')).toBe('x'.repeat(80))
    expect(s.debts.map((d) => d.person)).toEqual(['  ', 'x'.repeat(120), 7])
  })

  it('leaves debts past the people limit unlinked rather than failing', async () => {
    const { s } = await loadedPeople(debtRows(...Array.from({ length: 502 }, (_, i) => debt(`d-${i}`, `Invented ${i}`))))
    expect(s.people).toHaveLength(500)
    expect(s.debts.filter((d) => d.personId === null).map((d) => d.id)).toEqual(['d-500', 'd-501'])
  })

  it('opens a V1 backup file with a person for its debt', async () => {
    const { data } = await openBackup(await v1File({ ...v1Payload(), debts: [V1_DEBT, debt('d-2', 'invented FRIEND ')] }), PW)
    expect(data.people).toEqual([{ id: 'person-1', name: 'Invented Friend', phone: null, archivedAt: null }])
    expect(data.debts.map((d) => d.personId)).toEqual(['person-1', 'person-1'])
  })

  const PERSON = { id: 'person-1', name: 'Invented Friend', phone: null, archivedAt: null }
  const current = (patch: Record<string, unknown>) => v2File({ ...everything(), schema: schemaVersion(), ...patch })
  it.each([
    ['too many people', { people: Array.from({ length: 501 }, (_, i) => ({ ...PERSON, id: `p-${i}` })) }],
    ['a blank name', { people: [{ ...PERSON, name: '  ' }] }],
    ['an untrimmed name', { people: [{ ...PERSON, name: ' Invented Friend' }] }],
    ['a long name', { people: [{ ...PERSON, name: 'x'.repeat(81) }] }],
    ['a bad phone', { people: [{ ...PERSON, phone: 'call me' }] }],
    ['a bad archive date', { people: [{ ...PERSON, archivedAt: '2026-13-01' }] }],
    ['a repeated person id', { people: [PERSON, PERSON] }],
    ['a debt pointing at nobody', { debts: [{ ...V1_DEBT, personId: 'person-9' }] }],
    ['a people list that is not a list', { people: { length: 1 } }],
  ])('rejects a backup with %s', async (_name, patch) => {
    await expect(openBackup(await current(patch), PW)).rejects.toThrow('invalid data')
  })

  it('accepts a debt with no person', async () => {
    const { data } = await openBackup(await current({ debts: [{ ...V1_DEBT, personId: null }] }), PW)
    expect(data.debts[0]?.personId).toBeNull()
  })

  it('merges people by id with the phone winning, and respects the limit', () => {
    const mine: AppState = { ...emptyState(), people: [{ ...PERSON, phone: '+00 1111' }] }
    const theirs = { ...everything(), people: [PERSON, { ...PERSON, id: 'person-2', name: 'Invented Other' }] }
    const plan = mergePlan(mine, theirs)
    expect(plan.people.map((p) => p.id)).toEqual(['person-2'])
    expect(plan.differences.map((x) => x.key)).toContain('people/person-1')
    expect(applyMerge(mine, plan, theirs).people[0]?.phone).toBe('+00 1111')
    const full: AppState = { ...emptyState(), people: Array.from({ length: 500 }, (_, i) => ({ ...PERSON, id: `p-${i}` })) }
    const capped = mergePlan(full, theirs)
    expect(capped.people).toEqual([])
    expect(capped.skipped.filter((x) => x.collection === 'people').map((x) => x.reason)).toEqual(['Too many people', 'Too many people'])
  })

  it('keeps a debt whose person was left out, without its person link, and says so', async () => {
    const full: AppState = { ...emptyState(), people: Array.from({ length: 500 }, (_, i) => ({ ...PERSON, id: `p-${i}` })) }
    const theirs = everything()
    const plan = mergePlan(full, theirs)
    expect(plan.debts).toEqual([{ ...theirs.debts[0], personId: null }])
    expect(plan.skipped.some((x) => x.collection === 'debts' && x.reason.includes('person'))).toBe(true)
    const merged = applyMerge(full, plan, theirs)
    expect(merged.txns.map((t) => t.id)).toEqual(theirs.txns.map((t) => t.id))
    await expect(openBackup(await createBackup(merged, PW, TODAY), PW)).resolves.toBeTruthy()
  })
})

describe('groups and events (schema 8)', () => {
  const PERSON = { id: 'person-1', name: 'Invented Friend', phone: null, archivedAt: null }
  const GROUP = { id: 'group-1', name: 'Invented Diwali', memberIds: ['person-1'], archivedAt: null }
  const EVENT = { id: 'event-1', groupId: 'group-1', name: 'Invented Dinner', memberIds: ['person-1'], startDate: null, endDate: null, budget: null, simplify: true, archivedAt: null }
  const schema7Rows = () => [...v1Rows().filter((r) => r.collection !== 'debts'), row('debts', migratedDebt), row('txns', migratedTxn), row('people', migratedPerson), stamp(7)]

  it('loads a schema 7 database with everything kept and nothing added', async () => {
    const db = dbWith(schema7Rows())
    const { spy, applied } = spied(db)
    const reports: unknown[] = []
    const s = await loadState(spy, undefined, undefined, { snapshots: db, now: () => 5, onUpgraded: (r) => reports.push(r) })
    expect(s).toEqual(migratedState())
    expect(s.groups).toEqual([])
    expect(s.events).toEqual([])
    expect(applied).toEqual([{ puts: [stamp(schemaVersion())], deletes: [] }])
    expect(reports).toEqual([{ from: 7, to: schemaVersion(), at: 5, changed: {} }])
  })

  it('opens a schema 7 backup file with empty groups and events', async () => {
    const { groups: _g, events: _e, sharedExpenses: _x, ...old } = everything()
    const { data } = await openBackup(await v2File({ ...old, schema: 7 }), PW)
    expect(data.groups).toEqual([])
    expect(data.events).toEqual([])
    expect(data.people).toEqual(everything().people)
  })

  it('opens a V1 backup file with empty groups and events', async () => {
    const { data } = await openBackup(await v1File(), PW)
    expect([data.groups, data.events]).toEqual([[], []])
  })

  it('round-trips groups and events through a backup', async () => {
    const s = everything()
    const { data } = await openBackup(await createBackup(s, PW, TODAY), PW)
    expect([data.groups, data.events]).toEqual([s.groups, s.events])
  })

  const current = (patch: Record<string, unknown>) => v2File({ ...everything(), schema: schemaVersion(), ...patch })
  const people = (n: number) => Array.from({ length: n }, (_, i) => ({ ...PERSON, id: `p-${i}` }))
  it.each([
    ['too many groups', { groups: Array.from({ length: 201 }, (_, i) => ({ ...GROUP, id: `g-${i}` })), events: [] }],
    ['too many events', { events: Array.from({ length: 501 }, (_, i) => ({ ...EVENT, id: `e-${i}`, groupId: null })) }],
    ['too many events in a group', { events: Array.from({ length: 101 }, (_, i) => ({ ...EVENT, id: `e-${i}` })) }],
    ['a group member who is nobody', { groups: [{ ...GROUP, memberIds: ['person-9'] }] }],
    ['an event member who is nobody', { events: [{ ...EVENT, memberIds: ['person-9'] }] }],
    ['the user as a member', { events: [{ ...EVENT, memberIds: ['me'] }] }],
    ['an event in a group that is nobody', { events: [{ ...EVENT, groupId: 'group-9' }] }],
    ['a repeated group member', { groups: [{ ...GROUP, memberIds: ['person-1', 'person-1'] }] }],
    ['a repeated event member', { events: [{ ...EVENT, memberIds: ['person-1', 'person-1'] }] }],
    ['51 group members', { people: people(51), groups: [{ ...GROUP, memberIds: people(51).map((p) => p.id) }], events: [], debts: [] }],
    ['51 event members', { people: people(51), groups: [], events: [{ ...EVENT, groupId: null, memberIds: people(51).map((p) => p.id) }], debts: [] }],
    ['members that are not a list', { groups: [{ ...GROUP, memberIds: { length: 1 } }] }],
    ['a member id that is not text', { groups: [{ ...GROUP, memberIds: [7] }] }],
    ['an end before the start', { events: [{ ...EVENT, startDate: '2026-11-03', endDate: '2026-11-01' }] }],
    ['a made-up date', { events: [{ ...EVENT, startDate: '2026-02-30' }] }],
    ['a zero budget', { events: [{ ...EVENT, budget: 0 }] }],
    ['a fractional budget', { events: [{ ...EVENT, budget: 10.5 }] }],
    ['a simplify that is not true or false', { events: [{ ...EVENT, simplify: 'yes' }] }],
    ['a blank group name', { groups: [{ ...GROUP, name: ' ' }] }],
    ['a long event name', { events: [{ ...EVENT, name: 'x'.repeat(81) }] }],
    ['a repeated group id', { groups: [GROUP, GROUP] }],
    ['a groups list that is not a list', { groups: { length: 1 } }],
  ])('rejects a backup with %s', async (_name, patch) => {
    await expect(openBackup(await current(patch), PW)).rejects.toThrow('invalid data')
  })

  it('accepts open-ended dates and a standalone event with no members', async () => {
    const events = [{ ...EVENT, startDate: '2026-11-01' }, { ...EVENT, id: 'event-2', groupId: null, memberIds: [], endDate: '2026-11-01' }]
    const { data } = await openBackup(await current({ events }), PW)
    expect(data.events).toEqual(events)
  })

  it('merges groups and events by id with the phone winning', () => {
    const mine: AppState = { ...emptyState(), people: [PERSON], groups: [{ ...GROUP, name: 'Invented Mine' }], events: [{ ...EVENT, simplify: false }] }
    const theirs = { ...everything(), groups: [GROUP, { ...GROUP, id: 'group-2' }], events: [EVENT, { ...EVENT, id: 'event-2', groupId: 'group-2' }] }
    const plan = mergePlan(mine, theirs)
    expect(plan.groups.map((g) => g.id)).toEqual(['group-2'])
    expect(plan.events.map((e) => e.id)).toEqual(['event-2'])
    expect(plan.differences.map((x) => x.key)).toEqual(expect.arrayContaining(['groups/group-1', 'events/event-1']))
    const merged = applyMerge(mine, plan, theirs)
    expect(merged.groups[0]?.name).toBe('Invented Mine')
    expect(merged.events[0]?.simplify).toBe(false)
    expect(applyMerge(mine, plan, theirs, ['groups/group-1']).groups[0]?.name).toBe('Invented Diwali')
  })

  it('respects the group and event limits in a merge, without refusing the rest', () => {
    const full: AppState = { ...emptyState(), groups: Array.from({ length: 200 }, (_, i) => ({ ...GROUP, id: `g-${i}`, memberIds: [] })) }
    const plan = mergePlan(full, everything())
    expect(plan.groups).toEqual([])
    expect(plan.skipped.find((x) => x.collection === 'groups')?.reason).toBe('Too many groups')
    expect(plan.events).toEqual([{ ...everything().events[0], groupId: null }])
    expect(plan.skipped.some((x) => x.collection === 'events' && x.reason.includes('group'))).toBe(true)
    expect(plan.txns).toHaveLength(1)

    const events: AppState = { ...emptyState(), events: Array.from({ length: 500 }, (_, i) => ({ ...EVENT, id: `e-${i}`, groupId: null, memberIds: [] })) }
    const capped = mergePlan(events, everything())
    expect(capped.events).toEqual([])
    expect(capped.skipped.find((x) => x.collection === 'events')?.reason).toBe('Too many events')

    const inGroup: AppState = { ...emptyState(), people: [PERSON], groups: [GROUP], events: Array.from({ length: 100 }, (_, i) => ({ ...EVENT, id: `e-${i}` })) }
    const perGroup = mergePlan(inGroup, everything())
    expect(perGroup.events).toEqual([{ ...everything().events[0], groupId: null }])
  })

  it('drops members left out of the merge and lists the record', async () => {
    const full: AppState = { ...emptyState(), people: Array.from({ length: 500 }, (_, i) => ({ ...PERSON, id: `p-${i}` })) }
    const theirs = everything()
    const plan = mergePlan(full, theirs)
    expect(plan.groups).toEqual([{ ...theirs.groups[0], memberIds: [] }])
    expect(plan.events).toEqual([{ ...theirs.events[0], memberIds: [] }])
    expect(plan.skipped.filter((x) => x.collection === 'groups' || x.collection === 'events').map((x) => x.reason)).toEqual(['Added without 1 person who was left out', 'Added without 1 person who was left out'])
    const merged = applyMerge(full, plan, theirs)
    await expect(openBackup(await createBackup(merged, PW, TODAY), PW)).resolves.toBeTruthy()
  })
})

describe('shared expenses (schema 9)', () => {
  const PERSON = { id: 'person-1', name: 'Invented Friend', phone: null, archivedAt: null }
  const EVENT = { id: 'event-1', groupId: null, name: 'Invented Dinner', memberIds: ['person-1'], startDate: null, endDate: null, budget: null, simplify: true, archivedAt: null }
  const SHARE_TXN: Txn = { id: 't-share', type: 'out', amount: 12500, categoryId: 'food', payee: 'Invented Dinner Place', note: '', date: '2026-01-11', source: 'manual', refundOf: null, cashKind: null, sharedExpenseId: 'shared-1' }
  const EXPENSE = { id: 'shared-1', eventId: 'event-1', paidBy: 'me', total: 25000, date: '2026-01-11', payee: 'Invented Dinner Place', note: '', method: 'equal', shares: [{ who: 'me', amount: 12500 }, { who: 'person-1', amount: 12500 }], txnId: 't-share', messageId: null }
  const mine = (): AppState => ({ ...emptyState(), people: [PERSON], events: [EVENT], txns: [SHARE_TXN], sharedExpenses: [EXPENSE] } as unknown as AppState)
  const backup = (patch: Record<string, unknown> = {}) => ({ ...mine(), ...patch }) as unknown as AppState

  it('loads a schema 8 database: every entry gains an empty link, nothing else changes', async () => {
    const db = dbWith([...v1Rows().filter((r) => r.collection !== 'debts'), row('debts', migratedDebt), row('txns', { ...V1_TXN, refundOf: null, cashKind: null } as Txn), row('people', migratedPerson), stamp(8)])
    const reports: unknown[] = []
    const s = await loadState(db, undefined, undefined, { snapshots: db, now: () => 5, onUpgraded: (r) => reports.push(r) })
    expect(s.txns).toEqual([{ ...V1_TXN, refundOf: null, cashKind: null, sharedExpenseId: null, settlementId: null }])
    expect(s.sharedExpenses).toEqual([])
    expect(reports).toEqual([{ from: 8, to: schemaVersion(), at: 5, changed: { txns: 1 } }])
  })

  it('opens a schema 8 backup file with no shared expenses', async () => {
    const { sharedExpenses: _x, ...old } = everything()
    const { data } = await openBackup(await v2File({ ...old, txns: [{ ...V1_TXN, refundOf: null, cashKind: null }], schema: 8 }), PW)
    expect(data.sharedExpenses).toEqual([])
    expect(data.txns).toEqual([{ ...V1_TXN, refundOf: null, cashKind: null, sharedExpenseId: null, settlementId: null }])
    expect(data.settlements).toEqual([])
  })

  it('round-trips a shared expense and its share entry', async () => {
    const { data } = await openBackup(await createBackup(mine(), PW, TODAY), PW)
    expect([data.sharedExpenses, data.txns]).toEqual([[EXPENSE], [SHARE_TXN]])
  })

  const current = (patch: Record<string, unknown>) => v2File({ ...mine(), schema: schemaVersion(), ...patch })
  const withExpense = (patch: Record<string, unknown>) => ({ sharedExpenses: [{ ...EXPENSE, ...patch }] })
  it.each([
    ['shares that do not sum to the total', withExpense({ total: 25001 })],
    ['shares that go over the total', withExpense({ shares: [{ who: 'me', amount: 12500 }, { who: 'person-1', amount: 12501 }] })],
    ['a negative share', withExpense({ shares: [{ who: 'me', amount: 12500 }, { who: 'person-1', amount: 13500 }, { who: 'person-1', amount: -1000 }] })],
    ['a repeated person in the split', withExpense({ shares: [{ who: 'me', amount: 12500 }, { who: 'person-1', amount: 6250 }, { who: 'person-1', amount: 6250 }] })],
    ['52 shares', withExpense({ shares: Array.from({ length: 52 }, (_, i) => ({ who: i ? `p-${i}` : 'me', amount: i ? 0 : 25000 })) })],
    ['shares that are not a list', withExpense({ shares: { length: 1 } })],
    ['no shares', withExpense({ shares: [] })],
    ['an unknown event', withExpense({ eventId: 'event-9' })],
    ['an unknown person in the split', withExpense({ shares: [{ who: 'me', amount: 12500 }, { who: 'person-9', amount: 12500 }] })],
    ['an unknown payer', withExpense({ paidBy: 'person-9' })],
    ['an unknown method', withExpense({ method: 'percent' })],
    ['a zero total', withExpense({ total: 0, shares: [{ who: 'me', amount: 0 }] })],
    ['a share entry that is missing', withExpense({ txnId: 't-9' })],
    ['no share entry for a share of yours', { ...withExpense({ txnId: null }), txns: [] }],
    ['a share entry for a zero share', { ...withExpense({ shares: [{ who: 'me', amount: 0 }, { who: 'person-1', amount: 25000 }] }) }],
    ['a share entry with another amount', { txns: [{ ...SHARE_TXN, amount: 12000 }] }],
    ['a share entry that points elsewhere', { txns: [{ ...SHARE_TXN, sharedExpenseId: null }] }],
    ['an entry linked to no expense', { txns: [SHARE_TXN, { ...SHARE_TXN, id: 't-other' }] }],
    ['a share entry that is cash', { txns: [{ ...SHARE_TXN, cashKind: 'spend' }] }],
    ['an unknown message', withExpense({ messageId: 'm-9' })],
    ['a person whose id is the user', { people: [{ ...PERSON, id: 'me' }] }],
  ])('rejects a backup with %s', async (_name, patch) => {
    await expect(openBackup(await current(patch), PW)).rejects.toThrow('invalid data')
  })

  it('rejects a backup with too many shared expenses', async () => {
    // Made with createBackup, which encodes large files in chunks.
    const many = { ...mine(), sharedExpenses: Array.from({ length: 5001 }, (_, i) => ({ ...EXPENSE, id: `x-${i}`, txnId: null, shares: [{ who: 'person-1', amount: 25000 }] })), txns: [] } as unknown as AppState
    await expect(openBackup(await createBackup(many, PW, TODAY), PW)).rejects.toThrow('too many shared expenses')
  })

  it('accepts a payer outside the split and an expense with no share of yours', async () => {
    const expense = { ...EXPENSE, paidBy: 'person-1', shares: [{ who: 'me', amount: 25000 }] }
    const other = { ...EXPENSE, id: 'shared-2', txnId: null, method: 'shares', shares: [{ who: 'person-1', amount: 25000, weight: 2 }] }
    const { data } = await openBackup(await current({ txns: [{ ...SHARE_TXN, amount: 25000 }], sharedExpenses: [expense, other] }), PW)
    expect(data.sharedExpenses).toEqual([expense, other])
  })

  it('merges the same expense with different splits: the phone wins, and a broken override changes nothing', () => {
    const theirs = backup({ sharedExpenses: [{ ...EXPENSE, shares: [{ who: 'me', amount: 5000 }, { who: 'person-1', amount: 20000 }] }] })
    const plan = mergePlan(mine(), theirs)
    expect(plan.sharedExpenses).toEqual([])
    expect(plan.differences.map((x) => x.key)).toEqual(['sharedExpenses/shared-1'])
    expect(applyMerge(mine(), plan, theirs).sharedExpenses).toEqual([EXPENSE])
    // Their split says your share is ₹50, but the phone's entry says ₹125.
    expect(() => applyMerge(mine(), plan, theirs, ['sharedExpenses/shared-1'])).toThrow('nothing was merged')
  })

  it('skips an expense whose event is left out, with its share entry, and keeps the rest', async () => {
    const full: AppState = { ...emptyState(), people: [PERSON], events: Array.from({ length: 500 }, (_, i) => ({ ...EVENT, id: `e-${i}`, memberIds: [] })) }
    const theirs = backup()
    const plan = mergePlan(full, theirs)
    expect(plan.sharedExpenses).toEqual([])
    expect(plan.txns).toEqual([])
    expect(plan.skipped.filter((x) => x.collection === 'sharedExpenses' || x.collection === 'txns').map((x) => x.reason)).toEqual([
      'Left out, because its event was left out', 'Left out with its shared expense',
    ])
    const merged = applyMerge(full, plan, theirs)
    await expect(openBackup(await createBackup(merged, PW, TODAY), PW)).resolves.toBeTruthy()
  })

  it('skips an expense whose people are left out', () => {
    const full: AppState = { ...emptyState(), people: Array.from({ length: 500 }, (_, i) => ({ ...PERSON, id: `p-${i}` })), events: [{ ...EVENT, memberIds: [] }] }
    const plan = mergePlan(full, backup())
    expect(plan.sharedExpenses).toEqual([])
    expect(plan.txns).toEqual([])
    expect(plan.skipped.find((x) => x.collection === 'sharedExpenses')?.reason).toBe('Left out, because someone in it was left out')
  })

  it('skips a backup share entry for an expense the phone has with another entry', async () => {
    const theirs = backup({ txns: [{ ...SHARE_TXN, id: 't-other' }], sharedExpenses: [{ ...EXPENSE, txnId: 't-other' }] })
    const plan = mergePlan(mine(), theirs)
    expect(plan.txns).toEqual([])
    expect(plan.skipped.find((x) => x.collection === 'txns')?.reason).toBe('Belongs to a shared expense that differs on this phone')
    const merged = applyMerge(mine(), plan, theirs)
    expect(merged.txns).toEqual([SHARE_TXN])
    await expect(openBackup(await createBackup(merged, PW, TODAY), PW)).resolves.toBeTruthy()
  })

  it('adds a new expense with its entry into a phone that has the event', async () => {
    const phone: AppState = { ...emptyState(), people: [PERSON], events: [EVENT] } as unknown as AppState
    const plan = mergePlan(phone, backup())
    expect(plan.sharedExpenses).toEqual([EXPENSE])
    expect(plan.txns).toEqual([SHARE_TXN])
    const merged = applyMerge(phone, plan, backup())
    await expect(openBackup(await createBackup(merged, PW, TODAY), PW)).resolves.toBeTruthy()
  })
})

describe('settlements (schema 10)', () => {
  it('adds a blank settlement link when upgrading schema 9 rows and backups', async () => {
    const oldTxn = { ...V1_TXN, refundOf: null, cashKind: null, sharedExpenseId: null }
    const db = dbWith([row('txns', oldTxn), stamp(9)])
    const loaded = await loadState(db)
    expect(loaded.txns).toEqual([{ ...oldTxn, settlementId: null }])
    expect(loaded.settlements).toEqual([])
    const { data } = await openBackup(await v2File({ ...emptyState(), txns: [oldTxn], schema: 9 }), PW)
    expect(data.txns).toEqual([{ ...oldTxn, settlementId: null }])
    expect(data.settlements).toEqual([])
  })
})
