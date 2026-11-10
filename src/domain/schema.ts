import type { AppState } from './types'

export interface Row {
  collection: string
  id: string
  json: string
}

/**
 * Every stored part of AppState, and how it is stored. The rest of the storage and backup code derives from this.
 *
 * A new collection: add it to AppState, emptyState and here, with `since` set to the schema version it arrives in,
 * and add an entry to MIGRATIONS to bump the version, even if that entry only returns its rows. The compiler then asks
 * for a backup validator, and the tests in store/migrations.test.ts ask for fixture data.
 * A new settings field: add it to Settings and emptyState. Saved settings merge over the defaults.
 * A new field on a list item: add it to the type and its backup validator, and add a migration that fills it in.
 *
 * Backups exclude settings on purpose. They describe this phone (last scan, onboarding, whether SMS reading is on),
 * so restoring them could turn SMS reading on again without consent.
 */
export const COLLECTIONS = {
  bills: { kind: 'list', backup: true, since: 5 },
  txns: { kind: 'list', backup: true, since: 1 },
  payeeAliases: { kind: 'list', backup: true, since: 4 },
  subs: { kind: 'list', backup: true, since: 1 },
  subDismissals: { kind: 'list', backup: true, since: 6 },
  debts: { kind: 'list', backup: true, since: 1 },
  people: { kind: 'list', backup: true, since: 7 },
  groups: { kind: 'list', backup: true, since: 8 },
  events: { kind: 'list', backup: true, since: 8 },
  sharedExpenses: { kind: 'list', backup: true, since: 9 },
  settlements: { kind: 'list', backup: true, since: 10 },
  messages: { kind: 'list', backup: true, since: 1 },
  categories: { kind: 'list', backup: true, since: 1 },
  rules: { kind: 'meta', backup: true, since: 1 },
  settings: { kind: 'meta', backup: false, since: 1 },
} as const satisfies Record<keyof AppState, { kind: 'list' | 'meta'; backup: boolean; since: number }>

type Defs = typeof COLLECTIONS
type Name = keyof Defs
type NameOf<Filter> = { [K in Name]: Defs[K] extends Filter ? K : never }[Name]
export type ListName = NameOf<{ kind: 'list' }>
export type MetaName = NameOf<{ kind: 'meta' }>
export type BackupListName = NameOf<{ kind: 'list'; backup: true }>
export type BackupMetaName = NameOf<{ kind: 'meta'; backup: true }>

const names = <N extends Name>(keep: (def: Defs[Name]) => boolean) => (Object.keys(COLLECTIONS) as Name[]).filter((name) => keep(COLLECTIONS[name])) as N[]
export const LIST_NAMES = names<ListName>((d) => d.kind === 'list')
export const META_NAMES = names<MetaName>((d) => d.kind === 'meta')
export const BACKUP_LIST_NAMES = names<BackupListName>((d) => d.kind === 'list' && d.backup)
export const BACKUP_META_NAMES = names<BackupMetaName>((d) => d.kind === 'meta' && d.backup)

/**
 * Pure steps over raw rows. MIGRATIONS[0] turns schema 1 into 2, and so on, so only ever append.
 * Rows suit a migration better than AppState, because they may be partial: defaults are only saved once edited.
 */
export type Migration = (rows: Row[]) => Row[]
export const MIGRATIONS: readonly Migration[] = [(rows) => rows.map((r) => {
  if (r.collection !== 'txns') return r
  const value = parseRow(r)
  return { ...r, json: JSON.stringify({ ...value, refundOf: null }) }
}), (rows) => rows.map((r) => {
  if (r.collection !== 'txns') return r
  const value = parseRow(r)
  return { ...r, json: JSON.stringify({ ...value, cashKind: null }) }
}), (rows) => rows, (rows) => rows, (rows) => rows, linkDebtsToPeople, (rows) => rows, (rows) => rows.map((r) => {
  if (r.collection !== 'txns') return r
  const value = parseRow(r)
  return { ...r, json: JSON.stringify({ ...value, sharedExpenseId: null }) }
}), (rows) => rows.map((r) => {
  if (r.collection !== 'txns') return r
  const value = parseRow(r)
  return { ...r, json: JSON.stringify({ ...value, settlementId: null }) }
})]
/**
 * Schema 7: one person per distinct debt name, matched trimmed and case-insensitively, keeping the first spelling seen.
 * Only `personId` is added to a debt. Values are frozen here, so later changes to the people limits can't change this step.
 */
function linkDebtsToPeople(rows: Row[]): Row[] {
  const ids = new Map<string, string>()
  const people: Row[] = []
  const linked = rows.map((r) => {
    if (r.collection !== 'debts') return r
    const value = parseRow(r)
    const name = (typeof value.person === 'string' ? value.person.trim() : '').slice(0, 80).trim() || 'Someone'
    const key = name.toLowerCase()
    let personId = ids.get(key) ?? null
    if (!personId && people.length < 500) {
      personId = `person-${people.length + 1}`
      ids.set(key, personId)
      people.push({ collection: 'people', id: personId, json: JSON.stringify({ id: personId, name, phone: null, archivedAt: null }) })
    }
    return { ...r, json: JSON.stringify({ ...value, personId }) }
  })
  return [...linked, ...people]
}
export const schemaVersion = (migrations: readonly Migration[] = MIGRATIONS) => migrations.length + 1

/** V1 stored no version, so a database without this row is schema 1. */
const VERSION_ID = 'schemaVersion'
export const versionRow = (version: number): Row => ({ collection: 'meta', id: VERSION_ID, json: String(version) })
const isVersionRow = (r: Row) => r.collection === 'meta' && r.id === VERSION_ID

export function storedVersion(rows: Row[]): number {
  const row = rows.find(isVersionRow)
  if (!row) return 1
  if (!/^[1-9]\d{0,8}$/.test(row.json)) throw new Error('The stored schema version is damaged.')
  return Number(row.json)
}

/** Returns the rows at the current schema, stamped. Throws, having changed nothing, if that isn't possible. */
export function migrateRows(rows: Row[], migrations: readonly Migration[] = MIGRATIONS): Row[] {
  const from = storedVersion(rows)
  const to = schemaVersion(migrations)
  if (from > to) throw new Error(`This data came from a newer version of Kaasu (schema ${from}, this app knows ${to}). Update the app.`)
  // Copies, so a migration that edits a row in place can't hide the change from whoever compares against `rows`.
  const data = rows.filter((r) => !isVersionRow(r)).map((r) => ({ ...r }))
  return [...migrations.slice(from - 1).reduce((current, migrate) => migrate(current), data), versionRow(to)]
}

export const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

/** The message names the collection only, because a parser's error can quote the row's private text. */
function parseRow(r: Row): Record<string, unknown> {
  const damaged = () => new Error(`Stored data is damaged in ${r.collection}.`)
  let value: unknown
  try {
    value = JSON.parse(r.json)
  } catch {
    throw damaged()
  }
  if (!isRecord(value)) throw damaged()
  return value
}

export const listFromRows = (rows: Row[], name: ListName) =>
  rows.filter((r) => r.collection === name).map((r) => {
    const item = parseRow(r)
    if (item.id !== r.id) throw new Error(`Stored data is damaged in ${name}.`)
    return item as { id: string }
  })

export const metaFromRows = (rows: Row[], name: MetaName) => {
  const row = rows.find((r) => r.collection === 'meta' && r.id === name)
  return row ? parseRow(row) : undefined
}
