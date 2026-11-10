import { describe, expect, it } from 'vitest'
import { addDebt, deleteDebt, emptyState, ingestInbox, logMessage, markAsked, recordRepayment } from './ledger'
import {
  addPerson, archivePerson, deletePerson, findPeople, MAX_PEOPLE, mergePeople, mergeSuggestions, personFor, personLabel, personTotals, renamePerson, unarchivePerson,
} from './people'
import type { AppState, Person } from './types'

const TODAY = '2026-11-07'
const person = (id: string, name: string, extra: Partial<Person> = {}): Person => ({ id, name, phone: null, archivedAt: null, ...extra })
const withPeople = (...people: Person[]): AppState => ({ ...emptyState(), people })
const lend = (s: AppState, name: string, amount = 1000, personId?: string) => addDebt(s, { person: name, personId, amount, note: '', date: TODAY, askOn: TODAY })

describe('people', () => {
  it('adds a person with a trimmed name and optional phone', () => {
    const s = addPerson(emptyState(), '  Invented Friend  ', ' +91 00000 00000 ')
    expect(s.people).toEqual([{ id: expect.any(String), name: 'Invented Friend', phone: '+91 00000 00000', archivedAt: null }])
    expect(addPerson(emptyState(), 'Invented Friend').people[0]?.phone).toBeNull()
  })

  it.each([[''], ['   '], ['x'.repeat(81)]])('rejects the name %j', (name) => {
    expect(() => addPerson(emptyState(), name)).toThrow()
  })

  it.each([['abc'], ['1'.repeat(21)], ['++1'], ['12-34']])('rejects the phone %j', (phone) => {
    expect(() => addPerson(emptyState(), 'Invented Friend', phone)).toThrow('phone')
  })

  it('allows two people with the same name, and tells them apart', () => {
    let s = addPerson(emptyState(), 'Invented Friend', '+00 1111')
    s = addPerson(s, 'invented friend')
    s = addPerson(s, 'Invented Other')
    const [a, b, c] = s.people
    expect(personLabel(s, a!)).toBe('Invented Friend · +00 1111')
    expect(personLabel(s, b!)).toBe('invented friend (2)')
    expect(personLabel(s, c!)).toBe('Invented Other')
  })

  it(`stops at ${MAX_PEOPLE} people`, () => {
    const s = withPeople(...Array.from({ length: MAX_PEOPLE }, (_, i) => person(`p-${i}`, `Invented ${i}`)))
    expect(() => addPerson(s, 'One More')).toThrow('500')
    expect(() => personFor(s, 'One More')).toThrow('500')
  })

  it('renames a person, and their debts show the new name', () => {
    let s = lend(emptyState(), 'Invented Friend')
    const id = s.people[0]!.id
    s = renamePerson(s, id, ' Invented Pal ')
    expect(s.people[0]?.name).toBe('Invented Pal')
    expect(s.debts[0]).toMatchObject({ person: 'Invented Pal', personId: id })
    expect(s.txns[0]?.payee).toBe('Lent to Invented Friend')
  })

  it('archives and unarchives, and hides archived people from search', () => {
    let s = withPeople(person('p-1', 'Invented Friend'), person('p-2', 'Invented Other'))
    s = archivePerson(s, 'p-1', TODAY)
    expect(s.people[0]?.archivedAt).toBe(TODAY)
    expect(findPeople(s, 'invented').map((p) => p.id)).toEqual(['p-2'])
    expect(findPeople(s, 'invented', true).map((p) => p.id)).toEqual(['p-1', 'p-2'])
    expect(unarchivePerson(s, 'p-1').people[0]?.archivedAt).toBeNull()
  })

  it('finds people by name or phone, case-insensitively, sorted by name', () => {
    const s = withPeople(person('p-1', 'Zed Invented'), person('p-2', 'Arun Invented', { phone: '+00 5555' }), person('p-3', 'Other'))
    expect(findPeople(s, 'INVENTED').map((p) => p.id)).toEqual(['p-2', 'p-1'])
    expect(findPeople(s, '5555').map((p) => p.id)).toEqual(['p-2'])
    expect(findPeople(s, '').map((p) => p.id)).toEqual(['p-2', 'p-3', 'p-1'])
  })

  it('deletes a person only when they have no debts', () => {
    const s = lend(addPerson(emptyState(), 'Invented Alone'), 'Invented Friend')
    const alone = s.people.find((p) => p.name === 'Invented Alone')!
    const friend = s.people.find((p) => p.name === 'Invented Friend')!
    expect(deletePerson(s, alone.id).people).toEqual([friend])
    expect(() => deletePerson(s, friend.id)).toThrow('Archive')
  })

  it('totals what a person still owes across their debts', () => {
    let s = lend(emptyState(), 'Invented Friend', 1000)
    s = lend(s, 'invented friend', 500)
    s = recordRepayment(s, s.debts[0]!.id, 300, TODAY)
    expect(s.people).toHaveLength(1)
    expect(personTotals(s, s.people[0]!.id)).toEqual({ lent: 1500, repaid: 300, left: 1200, debts: 2, shared: 0, combined: 1200 })
  })
})

describe('the person picker', () => {
  it('reuses a person by trimmed, case-insensitive name, and creates one otherwise', () => {
    const s = withPeople(person('p-1', 'Invented Friend'))
    const same = personFor(s, '  invented FRIEND ')
    expect(same.person.id).toBe('p-1')
    expect(same.state).toBe(s)
    const created = personFor(s, 'Invented Friend Kumar')
    expect(created.person).toMatchObject({ name: 'Invented Friend Kumar', phone: null, archivedAt: null })
    expect(created.state.people).toHaveLength(2)
  })

  it('brings back an archived person rather than making a second one', () => {
    const s = withPeople(person('p-1', 'Invented Friend', { archivedAt: TODAY }))
    const { state, person: found } = personFor(s, 'invented friend')
    expect(found.id).toBe('p-1')
    expect(state.people).toEqual([person('p-1', 'Invented Friend')])
  })

  it('links a new debt to an existing or new person', () => {
    let s = lend(withPeople(person('p-1', 'Invented Friend')), 'invented friend')
    expect(s.debts[0]).toMatchObject({ personId: 'p-1', person: 'Invented Friend' })
    s = lend(s, 'Invented Other')
    expect(s.people).toHaveLength(2)
    expect(s.debts[1]?.personId).toBe(s.people[1]?.id)
  })

  it('uses the picked person, even when two share a name', () => {
    const s = lend(withPeople(person('p-1', 'Invented Friend'), person('p-2', 'Invented Friend')), 'Invented Friend', 1000, 'p-2')
    expect(s.debts[0]?.personId).toBe('p-2')
    expect(() => lend(s, 'x', 1000, 'missing')).toThrow('no longer exists')
  })

  it('links the review "lent" path, for a new debt and an existing one', () => {
    let s = ingestInbox(withPeople(person('p-1', 'Invented Friend')), [
      { id: '1', address: 'VM-BANK', body: 'Rs 50 debited from a/c 1234 to a@b. UPI Ref 631188200451', date: 1 },
      { id: '2', address: 'VM-BANK', body: 'Rs 60 debited from a/c 1234 to a@b. UPI Ref 631188200452', date: 2 },
      { id: '3', address: 'VM-BANK', body: 'Rs 70 debited from a/c 1234 to a@b. UPI Ref 631188200453', date: 3 },
    ], 1000).state
    const [m1, m2, m3] = s.messages
    s = logMessage(s, m1!.id, { kind: 'lent', debtId: null, person: 'invented friend', askOn: TODAY, note: '' })
    expect(s.debts[0]).toMatchObject({ personId: 'p-1', person: 'Invented Friend' })
    s = logMessage(s, m2!.id, { kind: 'lent', debtId: s.debts[0]!.id, person: '', askOn: TODAY, note: '' })
    expect(s.debts).toHaveLength(1)
    s = logMessage(s, m3!.id, { kind: 'lent', debtId: null, person: 'Typed Name', personId: 'p-1', askOn: TODAY, note: '' })
    expect(s.debts[1]).toMatchObject({ personId: 'p-1', person: 'Invented Friend' })
    expect(s.people).toHaveLength(1)
  })

  it('leaves deleteDebt, recordRepayment and markAsked as they were', () => {
    let s = lend(emptyState(), 'Invented Friend')
    const before = s.debts[0]!
    s = markAsked(s, before.id, '2026-11-10', TODAY)
    s = recordRepayment(s, before.id, 100, TODAY)
    expect(s.debts[0]).toMatchObject({ personId: before.personId, person: before.person })
    s = deleteDebt(s, before.id)
    expect(s.debts).toEqual([])
    expect(s.people).toHaveLength(1)
  })
})

describe('merging people', () => {
  it('suggests names where one is the start of the other, or the same text', () => {
    const s = withPeople(person('p-1', 'Arun'), person('p-2', 'arun kumar'), person('p-3', 'Arunima'), person('p-4', 'ARUN'), person('p-5', 'Bala', { archivedAt: TODAY }), person('p-6', 'Bala K'))
    expect(mergeSuggestions(s).map((x) => [x.keep.id, x.drop.id])).toEqual([['p-2', 'p-1'], ['p-1', 'p-4'], ['p-2', 'p-4']])
  })

  it('suggests nothing for one person or unrelated names', () => {
    expect(mergeSuggestions(withPeople(person('p-1', 'Arun'), person('p-2', 'Bala')))).toEqual([])
  })

  it('moves the dropped person\'s debts to the kept one, and removes the dropped one', () => {
    let s = lend(emptyState(), 'Arun')
    s = lend(s, 'Arun Kumar')
    const [arun, kumar] = s.people
    s = mergePeople(s, kumar!.id, arun!.id)
    expect(s.people).toEqual([kumar])
    expect(s.debts.map((d) => [d.personId, d.person])).toEqual([[kumar!.id, 'Arun Kumar'], [kumar!.id, 'Arun Kumar']])
    expect(s.txns.map((t) => t.payee)).toEqual(['Lent to Arun', 'Lent to Arun Kumar'])
  })

  it('refuses to merge a person into themselves or a missing one', () => {
    const s = withPeople(person('p-1', 'Arun'))
    expect(() => mergePeople(s, 'p-1', 'p-1')).toThrow()
    expect(() => mergePeople(s, 'p-1', 'p-9')).toThrow('no longer exists')
  })
})
