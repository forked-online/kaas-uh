import { describe, expect, it } from 'vitest'
import { emptyState } from './ledger'
import {
  activeEvents, addEventMember, addGroupMember, archiveEvent, archiveGroup, createEvent, createGroup, deleteEvent, deleteGroup, editEvent, groupAdds,
  MAX_EVENTS, MAX_EVENTS_PER_GROUP, MAX_GROUPS, MAX_MEMBERS, membershipsOf, removeEventMember, removeGroupMember, renameGroup, setEventMembers, setGroupMembers, unarchiveGroup,
} from './events'
import { archivePerson, deletePerson, mergePeople } from './people'
import type { AppState, GroupEvent, Group, Person } from './types'

// Invented values only.
const TODAY = '2026-11-07'
const person = (id: string, name = `Invented ${id}`): Person => ({ id, name, phone: null, archivedAt: null })
const withPeople = (...ids: string[]): AppState => ({ ...emptyState(), people: ids.map((id) => person(id)) })
const group = (id: string, memberIds: string[] = [], extra: Partial<Group> = {}): Group => ({ id, name: `Invented ${id}`, memberIds, archivedAt: null, ...extra })
const event = (id: string, extra: Partial<GroupEvent> = {}): GroupEvent => ({ id, groupId: null, name: `Invented ${id}`, memberIds: [], startDate: null, endDate: null, budget: null, simplify: true, archivedAt: null, ...extra })
const many = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`)

describe('groups', () => {
  it('creates a group with a trimmed name and members', () => {
    const { state, group: g } = createGroup(withPeople('a', 'b'), '  Invented Diwali ', ['a', 'b'])
    expect(state.groups).toEqual([{ id: g.id, name: 'Invented Diwali', memberIds: ['a', 'b'], archivedAt: null }])
  })

  it.each([[''], ['  '], ['x'.repeat(81)]])('rejects the name %j', (name) => {
    expect(() => createGroup(emptyState(), name)).toThrow()
  })

  it('rejects members who are not saved people, repeats, the user, and more than the limit', () => {
    const s = withPeople(...many(MAX_MEMBERS + 1))
    expect(() => createGroup(s, 'Invented', ['nobody'])).toThrow('no longer exists')
    expect(() => createGroup(s, 'Invented', ['me'])).toThrow()
    expect(createGroup(s, 'Invented', ['p0', 'p0']).group.memberIds).toEqual(['p0'])
    expect(() => createGroup(s, 'Invented', many(MAX_MEMBERS + 1))).toThrow(`${MAX_MEMBERS}`)
    expect(createGroup(s, 'Invented', many(MAX_MEMBERS)).group.memberIds).toHaveLength(MAX_MEMBERS)
  })

  it('stops at the group limit', () => {
    const s = { ...emptyState(), groups: Array.from({ length: MAX_GROUPS }, (_, i) => group(`g${i}`)) }
    expect(() => createGroup(s, 'Invented')).toThrow(`${MAX_GROUPS}`)
  })

  it('renames, adds and removes members, archives and unarchives', () => {
    let s: AppState = { ...withPeople('a', 'b'), groups: [group('g')] }
    s = renameGroup(s, 'g', ' Invented Trip ')
    s = addGroupMember(s, 'g', 'a')
    s = addGroupMember(s, 'g', 'a')
    s = addGroupMember(s, 'g', 'b')
    s = removeGroupMember(s, 'g', 'a')
    expect(s.groups[0]).toEqual(group('g', ['b'], { name: 'Invented Trip' }))
    s = archiveGroup(s, 'g', TODAY)
    expect(s.groups[0]?.archivedAt).toBe(TODAY)
    expect(unarchiveGroup(s, 'g').groups[0]?.archivedAt).toBeNull()
    expect(() => renameGroup(s, 'missing', 'x')).toThrow('no longer exists')
  })

  it('removing a group member leaves them in its events', () => {
    let s: AppState = { ...withPeople('a', 'b'), groups: [group('g', ['a', 'b'])], events: [event('e', { groupId: 'g', memberIds: ['a', 'b'] })] }
    s = removeGroupMember(s, 'g', 'a')
    expect(s.groups[0]?.memberIds).toEqual(['b'])
    expect(s.events[0]?.memberIds).toEqual(['a', 'b'])
  })

  it('deletes an empty group, and asks to archive one with events', () => {
    const s: AppState = { ...emptyState(), groups: [group('g'), group('h')], events: [event('e', { groupId: 'h' })] }
    expect(deleteGroup(s, 'g').groups.map((g) => g.id)).toEqual(['h'])
    expect(() => deleteGroup(s, 'h')).toThrow('Archive')
  })
})

describe('events', () => {
  it('creates a standalone event with defaults', () => {
    const { state, event: e } = createEvent(withPeople('a'), { name: ' Invented Dinner ', memberIds: ['a'] })
    expect(state.events).toEqual([{ ...event(e.id, { name: 'Invented Dinner', memberIds: ['a'] }) }])
  })

  it("defaults an event's members to its group's", () => {
    const s: AppState = { ...withPeople('a', 'b'), groups: [group('g', ['a', 'b'])] }
    expect(createEvent(s, { name: 'Invented', groupId: 'g' }).event.memberIds).toEqual(['a', 'b'])
    expect(createEvent(s, { name: 'Invented', groupId: 'g', memberIds: ['b'] }).event.memberIds).toEqual(['b'])
    expect(() => createEvent(s, { name: 'Invented', groupId: 'missing' })).toThrow('no longer exists')
  })

  it('adds someone to the group when they join one of its events', () => {
    let s: AppState = { ...withPeople('a', 'b', 'c'), groups: [group('g', ['a'])] }
    const made = createEvent(s, { name: 'Invented', groupId: 'g', memberIds: ['a', 'b'] })
    s = made.state
    expect(s.groups[0]?.memberIds).toEqual(['a', 'b'])
    expect(groupAdds(s, 'g', ['a', 'b', 'c'])).toEqual(['c'])
    s = addEventMember(s, made.event.id, 'c')
    expect(s.groups[0]?.memberIds).toEqual(['a', 'b', 'c'])
    s = setEventMembers(s, made.event.id, ['c'])
    expect(s.events[0]?.memberIds).toEqual(['c'])
    expect(s.groups[0]?.memberIds).toEqual(['a', 'b', 'c'])
    s = removeEventMember(s, made.event.id, 'c')
    expect(s.events[0]?.memberIds).toEqual([])
  })

  it('refuses an event member who would take the group past its limit, and changes nothing', () => {
    const s: AppState = { ...withPeople(...many(MAX_MEMBERS + 1)), groups: [group('g', many(MAX_MEMBERS))], events: [event('e', { groupId: 'g' })] }
    expect(() => addEventMember(s, 'e', `p${MAX_MEMBERS}`)).toThrow(`${MAX_MEMBERS}`)
    expect(() => createEvent(s, { name: 'Invented', groupId: 'g', memberIds: [`p${MAX_MEMBERS}`] })).toThrow(`${MAX_MEMBERS}`)
  })

  it('edits name, dates, budget and simplify', () => {
    let s: AppState = { ...emptyState(), events: [event('e')] }
    s = editEvent(s, 'e', { name: 'Invented Trip', startDate: '2026-11-01', endDate: '2026-11-03', budget: 500000, simplify: false })
    expect(s.events[0]).toEqual(event('e', { name: 'Invented Trip', startDate: '2026-11-01', endDate: '2026-11-03', budget: 500000, simplify: false }))
    expect(editEvent(s, 'e', { budget: null, startDate: null }).events[0]).toMatchObject({ budget: null, startDate: null, endDate: '2026-11-03' })
  })

  it.each([
    ['an end before the start', { startDate: '2026-11-03', endDate: '2026-11-01' }],
    ['a made-up date', { startDate: '2026-02-30' }],
    ['a zero budget', { budget: 0 }],
    ['a fractional budget', { budget: 10.5 }],
    ['a negative budget', { budget: -100 }],
    ['a blank name', { name: ' ' }],
  ])('rejects %s', (_name, change) => {
    expect(() => editEvent({ ...emptyState(), events: [event('e')] }, 'e', change)).toThrow()
    expect(() => createEvent(emptyState(), { name: 'Invented', ...change })).toThrow()
  })

  it('stops at the event limits', () => {
    const full = { ...emptyState(), events: Array.from({ length: MAX_EVENTS }, (_, i) => event(`e${i}`)) }
    expect(() => createEvent(full, { name: 'Invented' })).toThrow(`${MAX_EVENTS}`)
    const groupFull: AppState = { ...emptyState(), groups: [group('g')], events: Array.from({ length: MAX_EVENTS_PER_GROUP }, (_, i) => event(`e${i}`, { groupId: 'g' })) }
    expect(() => createEvent(groupFull, { name: 'Invented', groupId: 'g' })).toThrow(`${MAX_EVENTS_PER_GROUP}`)
    expect(createEvent(groupFull, { name: 'Invented' }).state.events).toHaveLength(MAX_EVENTS_PER_GROUP + 1)
  })

  it('deletes and archives an event', () => {
    const s: AppState = { ...emptyState(), events: [event('e'), event('f')] }
    expect(deleteEvent(s, 'e').events.map((e) => e.id)).toEqual(['f'])
    expect(archiveEvent(s, 'e', TODAY).events[0]?.archivedAt).toBe(TODAY)
    expect(() => deleteEvent(s, 'missing')).toThrow('no longer exists')
  })
})

describe('active events', () => {
  const s: AppState = {
    ...emptyState(),
    events: [
      event('day', { startDate: TODAY, endDate: TODAY }),
      event('range', { startDate: '2026-11-01', endDate: '2026-11-30' }),
      event('past', { startDate: '2026-10-01', endDate: '2026-11-06' }),
      event('future', { startDate: '2026-11-08', endDate: '2026-11-09' }),
      event('openEnd', { startDate: '2026-11-01' }),
      event('openStart', { endDate: '2026-11-30' }),
      event('none'),
      event('archived', { startDate: TODAY, endDate: TODAY, archivedAt: TODAY }),
    ],
  }
  it('are those whose whole date range contains today', () => {
    expect(activeEvents(s, TODAY).map((e) => e.id)).toEqual(['day', 'range'])
    expect(activeEvents(s, '2026-11-30').map((e) => e.id)).toEqual(['range'])
  })
})

describe('people in groups and events', () => {
  const s: AppState = {
    ...withPeople('a', 'b', 'c'),
    groups: [group('g', ['a', 'b'])],
    events: [event('e', { groupId: 'g', memberIds: ['b'] }), event('f', { memberIds: ['c'] })],
  }

  it('lists where a person belongs', () => {
    expect(membershipsOf(s, 'b')).toEqual({ groups: [s.groups[0]], events: [s.events[0]] })
    expect(membershipsOf(s, 'c')).toEqual({ groups: [], events: [s.events[1]] })
  })

  it("can't delete a member of a group or event, and can archive them with memberships intact", () => {
    expect(() => deletePerson(s, 'a')).toThrow('Archive')
    expect(() => deletePerson(s, 'c')).toThrow('Archive')
    const archived = archivePerson(s, 'b', TODAY)
    expect(archived.groups).toEqual(s.groups)
    expect(archived.events).toEqual(s.events)
    expect(deletePerson({ ...s, people: [...s.people, person('d')] }, 'd').people).toHaveLength(3)
  })

  it('merging people moves memberships to the kept person without repeats', () => {
    const merged = mergePeople(s, 'b', 'a')
    expect(merged.groups[0]?.memberIds).toEqual(['b'])
    expect(mergePeople(s, 'a', 'c').events[1]?.memberIds).toEqual(['a'])
  })
})
