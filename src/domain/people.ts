import { inExpense, mergeShares, personShared } from './shared'
import type { AppState, Debt, Person } from './types'

export const MAX_PEOPLE = 500
export const MAX_PERSON_NAME = 80
export const MAX_PHONE = 20

const newId = () => crypto.randomUUID()
const keyOf = (name: string) => name.trim().toLowerCase()
const wordsOf = (name: string) => keyOf(name).split(/\s+/)

/** Digits and spaces, with an optional leading +. Length is checked first, and the pattern can't backtrack. */
export const isPhone = (x: unknown): x is string => typeof x === 'string' && x.length <= MAX_PHONE && /^\+?[\d ]+$/.test(x) && /\d/.test(x)
export const isPersonName = (x: unknown): x is string => typeof x === 'string' && x.length <= MAX_PERSON_NAME && x.length > 0 && x === x.trim()

function cleanName(name: string) {
  const clean = name.trim()
  if (!clean) throw new Error('Enter a name')
  if (clean.length > MAX_PERSON_NAME) throw new Error(`Keep the name under ${MAX_PERSON_NAME} characters`)
  return clean
}
function cleanPhone(phone: string | null) {
  const clean = phone?.trim() ?? ''
  if (!clean) return null
  if (!isPhone(clean)) throw new Error('Enter a phone number with digits, spaces and an optional +')
  return clean
}
const must = (s: AppState, id: string) => {
  const person = s.people.find((p) => p.id === id)
  if (!person) throw new Error('This person no longer exists')
  return person
}
function create(s: AppState, name: string, phone: string | null = null) {
  if (s.people.length >= MAX_PEOPLE) throw new Error(`Kaasu holds up to ${MAX_PEOPLE} people. Archive or merge some first`)
  const person: Person = { id: newId(), name: cleanName(name), phone: cleanPhone(phone), archivedAt: null }
  return { state: { ...s, people: [...s.people, person] }, person }
}
const patch = (s: AppState, id: string, change: (p: Person) => Person): AppState => {
  const updated = change(must(s, id))
  return { ...s, people: s.people.map((p) => (p.id === id ? updated : p)) }
}

export const addPerson = (s: AppState, name: string, phone: string | null = null) => create(s, name, phone).state

/** Debts keep their own copy of the name, so a rename updates them too. Entries keep the name they were logged with. */
export function renamePerson(s: AppState, id: string, name: string): AppState {
  const clean = cleanName(name)
  const next = patch(s, id, (p) => ({ ...p, name: clean }))
  return { ...next, debts: s.debts.map((d) => (d.personId === id ? { ...d, person: clean } : d)) }
}
export const setPersonPhone = (s: AppState, id: string, phone: string | null) => patch(s, id, (p) => ({ ...p, phone: cleanPhone(phone) }))
export const archivePerson = (s: AppState, id: string, today: string) => patch(s, id, (p) => ({ ...p, archivedAt: today }))
export const unarchivePerson = (s: AppState, id: string) => patch(s, id, (p) => ({ ...p, archivedAt: null }))

export function deletePerson(s: AppState, id: string): AppState {
  must(s, id)
  if (s.debts.some((d) => d.personId === id)) throw new Error('This person has debts. Archive them instead')
  if ([...s.groups, ...s.events].some((x) => x.memberIds.includes(id))) throw new Error('This person is in a group or event. Archive them instead')
  if (s.sharedExpenses.some((x) => inExpense(x, id))) throw new Error('This person is in a shared expense. Archive them instead')
  return { ...s, people: s.people.filter((p) => p.id !== id) }
}

/** By name or phone, sorted by name. Archived people only when asked for, so pickers never offer them. */
export function findPeople(s: AppState, search: string, includeArchived = false): Person[] {
  const key = keyOf(search)
  return s.people
    .filter((p) => (includeArchived || !p.archivedAt) && (!key || p.name.toLowerCase().includes(key) || (p.phone ?? '').includes(key)))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

/** Tells apart people who share a name: their phone, or a number in the order they were added. */
export function personLabel(s: AppState, person: Person) {
  const same = s.people.filter((p) => keyOf(p.name) === keyOf(person.name))
  if (same.length < 2) return person.name
  return person.phone ? `${person.name} · ${person.phone}` : `${person.name} (${same.indexOf(person) + 1})`
}

/** The person with this name, archived ones brought back, or a new one. Used when a debt is made from typed text. */
export function personFor(s: AppState, name: string): { state: AppState; person: Person } {
  const key = keyOf(cleanName(name))
  const found = s.people.find((p) => !p.archivedAt && keyOf(p.name) === key) ?? s.people.find((p) => keyOf(p.name) === key)
  if (!found) return create(s, name)
  if (!found.archivedAt) return { state: s, person: found }
  const person = { ...found, archivedAt: null }
  return { state: { ...s, people: s.people.map((p) => (p.id === person.id ? person : p)) }, person }
}

/** The person a new debt links to: the picked one if given, otherwise found or made from the typed name. */
export const linkPerson = (s: AppState, name: string, personId?: string | null) =>
  personId ? { state: s, person: must(s, personId) } : personFor(s, name)

const sum = (debts: Debt[], kind: 'lent' | 'repaid') => debts.reduce((a, d) => a + d.events.reduce((b, e) => b + (e.kind === kind ? e.amount ?? 0 : 0), 0), 0)
export function personTotals(s: AppState, id: string) {
  const debts = s.debts.filter((d) => d.personId === id)
  const lent = sum(debts, 'lent')
  const repaid = sum(debts, 'repaid')
  const shared = personShared(s, id).total
  return { lent, repaid, left: lent - repaid, debts: debts.length, shared, combined: lent - repaid + shared }
}

/** Starts with the same whole words, such as "Arun" and "Arun Kumar", or the same text. */
const related = (a: string[], b: string[]) => {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  return short.every((w, i) => w === long[i])
}

/** Likely duplicates among people who aren't archived. Only suggestions: nothing merges until the user applies one. */
export function mergeSuggestions(s: AppState): { keep: Person; drop: Person }[] {
  const active = s.people.filter((p) => !p.archivedAt).map((p) => ({ p, words: wordsOf(p.name) }))
  const out: { keep: Person; drop: Person }[] = []
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i]!
      const b = active[j]!
      if (!related(a.words, b.words)) continue
      out.push(b.words.length > a.words.length ? { keep: b.p, drop: a.p } : { keep: a.p, drop: b.p })
    }
  }
  return out
}

const swap = (ids: string[], dropId: string, keepId: string) => (ids.includes(dropId) ? [...new Set(ids.map((m) => (m === dropId ? keepId : m)))] : ids)

/** Moves the dropped person's debts, memberships and shared expenses to the kept one, then removes the dropped one. */
export function mergePeople(s: AppState, keepId: string, dropId: string): AppState {
  if (keepId === dropId) throw new Error('Choose two different people')
  const keep = must(s, keepId)
  must(s, dropId)
  return {
    ...s,
    people: s.people.filter((p) => p.id !== dropId),
    debts: s.debts.map((d) => (d.personId === dropId ? { ...d, personId: keepId, person: keep.name } : d)),
    groups: s.groups.map((g) => ({ ...g, memberIds: swap(g.memberIds, dropId, keepId) })),
    events: s.events.map((e) => ({ ...e, memberIds: swap(e.memberIds, dropId, keepId) })),
    sharedExpenses: s.sharedExpenses.map((x) => mergeShares(x, keepId, dropId)),
  }
}
