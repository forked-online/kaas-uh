import { isDate } from './dates'
import { MAX_PERSON_NAME } from './people'
import type { AppState, Group, GroupEvent } from './types'

export const MAX_GROUPS = 200
export const MAX_EVENTS = 500
export const MAX_EVENTS_PER_GROUP = 100
/** Groups and events alike. The user is never counted, because they are never a member. */
export const MAX_MEMBERS = 50
const MAX_BUDGET = 1_000_000_000_000

const newId = () => crypto.randomUUID()

function cleanName(name: string) {
  const clean = name.trim()
  if (!clean) throw new Error('Enter a name')
  if (clean.length > MAX_PERSON_NAME) throw new Error(`Keep the name under ${MAX_PERSON_NAME} characters`)
  return clean
}
/** Saved people only, each once, within the limit. */
function cleanMembers(s: AppState, ids: readonly string[]) {
  const unique = [...new Set(ids)]
  if (unique.length > MAX_MEMBERS) throw new Error(`Up to ${MAX_MEMBERS} people can be members`)
  const known = new Set(s.people.map((p) => p.id))
  if (unique.some((id) => !known.has(id))) throw new Error('A chosen person no longer exists')
  return unique
}
const mustGroup = (s: AppState, id: string) => {
  const group = s.groups.find((g) => g.id === id)
  if (!group) throw new Error('This group no longer exists')
  return group
}
const mustEvent = (s: AppState, id: string) => {
  const event = s.events.find((e) => e.id === id)
  if (!event) throw new Error('This event no longer exists')
  return event
}
const patchGroup = (s: AppState, id: string, change: (g: Group) => Group): AppState => {
  const updated = change(mustGroup(s, id))
  return { ...s, groups: s.groups.map((g) => (g.id === id ? updated : g)) }
}

export function createGroup(s: AppState, name: string, memberIds: readonly string[] = []): { state: AppState; group: Group } {
  if (s.groups.length >= MAX_GROUPS) throw new Error(`Kaasu holds up to ${MAX_GROUPS} groups. Archive or delete some first`)
  const group: Group = { id: newId(), name: cleanName(name), memberIds: cleanMembers(s, memberIds), archivedAt: null }
  return { state: { ...s, groups: [...s.groups, group] }, group }
}
export const renameGroup = (s: AppState, id: string, name: string) => {
  const clean = cleanName(name)
  return patchGroup(s, id, (g) => ({ ...g, name: clean }))
}
/** Removing someone from a group leaves them in its events, so no event's history changes. */
export const setGroupMembers = (s: AppState, id: string, memberIds: readonly string[]) => {
  const members = cleanMembers(s, memberIds)
  return patchGroup(s, id, (g) => ({ ...g, memberIds: members }))
}
export const addGroupMember = (s: AppState, id: string, personId: string) => setGroupMembers(s, id, [...mustGroup(s, id).memberIds, personId])
export const removeGroupMember = (s: AppState, id: string, personId: string) => setGroupMembers(s, id, mustGroup(s, id).memberIds.filter((m) => m !== personId))
export const archiveGroup = (s: AppState, id: string, today: string) => patchGroup(s, id, (g) => ({ ...g, archivedAt: today }))
export const unarchiveGroup = (s: AppState, id: string) => patchGroup(s, id, (g) => ({ ...g, archivedAt: null }))
export function deleteGroup(s: AppState, id: string): AppState {
  mustGroup(s, id)
  if (s.events.some((e) => e.groupId === id)) throw new Error('This group has events. Archive it instead')
  return { ...s, groups: s.groups.filter((g) => g.id !== id) }
}

/** The people who joining these event members would add to the group, for the screen's hint. */
export const groupAdds = (s: AppState, groupId: string, memberIds: readonly string[]) => {
  const current = new Set(mustGroup(s, groupId).memberIds)
  return [...new Set(memberIds)].filter((id) => !current.has(id))
}
/** Decision 3: an event member who isn't in the event's group joins the group. */
function joinGroup(s: AppState, groupId: string | null, memberIds: readonly string[]): AppState {
  if (!groupId) return s
  const adds = groupAdds(s, groupId, memberIds)
  return adds.length ? setGroupMembers(s, groupId, [...mustGroup(s, groupId).memberIds, ...adds]) : s
}

export interface EventDetails {
  name: string
  startDate: string | null
  endDate: string | null
  budget: number | null
  simplify: boolean
}
function checkDetails(d: EventDetails): EventDetails {
  const name = cleanName(d.name)
  if ((d.startDate !== null && !isDate(d.startDate)) || (d.endDate !== null && !isDate(d.endDate))) throw new Error('Enter a real date')
  if (d.startDate && d.endDate && d.endDate < d.startDate) throw new Error('The end date is before the start')
  if (d.budget !== null && (!Number.isSafeInteger(d.budget) || d.budget <= 0 || d.budget > MAX_BUDGET)) throw new Error('Enter a valid budget')
  return { ...d, name }
}

export function createEvent(
  s: AppState,
  input: Partial<EventDetails> & { name: string; groupId?: string | null; memberIds?: readonly string[] },
): { state: AppState; event: GroupEvent } {
  if (s.events.length >= MAX_EVENTS) throw new Error(`Kaasu holds up to ${MAX_EVENTS} events. Archive or delete some first`)
  const groupId = input.groupId ?? null
  const group = groupId ? mustGroup(s, groupId) : null
  if (group && s.events.filter((e) => e.groupId === group.id).length >= MAX_EVENTS_PER_GROUP) throw new Error(`A group holds up to ${MAX_EVENTS_PER_GROUP} events`)
  const details = checkDetails({ startDate: null, endDate: null, budget: null, simplify: true, ...input })
  const memberIds = cleanMembers(s, input.memberIds ?? group?.memberIds ?? [])
  const next = joinGroup(s, groupId, memberIds)
  const event: GroupEvent = { id: newId(), groupId, name: details.name, memberIds, startDate: details.startDate, endDate: details.endDate, budget: details.budget, simplify: details.simplify, archivedAt: null }
  return { state: { ...next, events: [...next.events, event] }, event }
}
export function editEvent(s: AppState, id: string, change: Partial<EventDetails>): AppState {
  const event = mustEvent(s, id)
  const details = checkDetails({ ...event, ...change })
  return { ...s, events: s.events.map((e) => (e.id === id ? { ...e, ...details } : e)) }
}
/** Members not in the event's group join it too. Members leaving the event stay in the group. */
export function setEventMembers(s: AppState, id: string, memberIds: readonly string[]): AppState {
  const event = mustEvent(s, id)
  const members = cleanMembers(s, memberIds)
  const next = joinGroup(s, event.groupId, members)
  return { ...next, events: next.events.map((e) => (e.id === id ? { ...e, memberIds: members } : e)) }
}
export const addEventMember = (s: AppState, id: string, personId: string) => setEventMembers(s, id, [...mustEvent(s, id).memberIds, personId])
export const removeEventMember = (s: AppState, id: string, personId: string) => setEventMembers(s, id, mustEvent(s, id).memberIds.filter((m) => m !== personId))
export const archiveEvent = (s: AppState, id: string, today: string): AppState => {
  mustEvent(s, id)
  return { ...s, events: s.events.map((e) => (e.id === id ? { ...e, archivedAt: today } : e)) }
}
export const unarchiveEvent = (s: AppState, id: string): AppState => {
  mustEvent(s, id)
  return { ...s, events: s.events.map((e) => (e.id === id ? { ...e, archivedAt: null } : e)) }
}
/** An event with shared expenses is archived, never deleted. */
export function deleteEvent(s: AppState, id: string): AppState {
  mustEvent(s, id)
  if (s.sharedExpenses.some((x) => x.eventId === id)) throw new Error('This event has shared expenses. Archive it instead')
  return { ...s, events: s.events.filter((e) => e.id !== id) }
}

/** Events to suggest today: not archived, with both dates set and today inside them. An open-ended event is never auto-active. */
export const activeEvents = (s: AppState, today: string) =>
  s.events.filter((e) => !e.archivedAt && e.startDate !== null && e.endDate !== null && e.startDate <= today && today <= e.endDate)

export const membershipsOf = (s: AppState, personId: string) => ({
  groups: s.groups.filter((g) => g.memberIds.includes(personId)),
  events: s.events.filter((e) => e.memberIds.includes(personId)),
})
