import { useState } from 'react'
import { localDate } from '../domain/dates'
import {
  addEventMember, addGroupMember, archiveEvent, archiveGroup, createEvent, createGroup, deleteEvent, deleteGroup, editEvent, groupAdds,
  removeEventMember, removeGroupMember, renameGroup, unarchiveEvent, unarchiveGroup,
} from '../domain/events'
import { formatInr, parseRupees } from '../domain/money'
import { linkPerson, personLabel } from '../domain/people'
import type { AppState, GroupEvent } from '../domain/types'
import { useStore } from '../store/AppStore'
import { Missing } from './moneyScreens'
import { Header } from './parts'
import { PersonPicker, type Picked } from './peopleScreens'

const nameOf = (s: AppState, id: string) => {
  const p = s.people.find((x) => x.id === id)
  return p ? personLabel(s, p) : 'Someone'
}
const span = (e: GroupEvent) => (e.startDate && e.endDate ? (e.startDate === e.endDate ? e.startDate : `${e.startDate} to ${e.endDate}`) : e.startDate ? `from ${e.startDate}` : e.endDate ? `until ${e.endDate}` : 'No dates')

function EventRows({ events }: { events: GroupEvent[] }) {
  const { go } = useStore()
  return (
    <div className="panel">
      {events.map((e) => (
        <button key={e.id} className="row" onClick={() => go('event', e.id)}>
          <span className="m"><div className="t">{e.name}</div><div className="s">{span(e)} · {e.memberIds.length} {e.memberIds.length === 1 ? 'member' : 'members'}</div></span>
          {e.archivedAt && <span className="pill">Archived</span>}
        </button>
      ))}
    </div>
  )
}

/** Picks a saved person, or adds the typed name as a new one, then hands their id on. */
function AddMember({ onAdd, hint, id }: { onAdd: (s: AppState, personId: string) => AppState; hint?: (picked: Picked) => string | null; id: string }) {
  const { update } = useStore()
  const [picked, setPicked] = useState<Picked>({ personId: null, name: '' })
  const add = () => {
    if (update((s) => {
      const { state, person } = linkPerson(s, picked.name, picked.personId)
      return onAdd(state, person.id)
    }, `${picked.name.trim()} added`)) setPicked({ personId: null, name: '' })
  }
  const note = picked.name.trim() ? hint?.(picked) : null
  return (
    <div className="card">
      <label className="f" htmlFor={id}>Add a member</label>
      <PersonPicker id={id} value={picked} onChange={setPicked} placeholder="Search or type a name" />
      {note && <p className="sub" role="note">{note}</p>}
      <button className="btn alt" disabled={!picked.name.trim()} onClick={add}>Add member</button>
    </div>
  )
}

function Members({ ids, onRemove }: { ids: string[]; onRemove: (personId: string) => void }) {
  const { state, go } = useStore()
  if (!ids.length) return <p className="empty">Only you so far.</p>
  return (
    <div className="panel">
      {ids.map((id) => (
        <div key={id} className="row">
          <button className="m" style={{ textAlign: 'left' }} onClick={() => go('person', id)}><div className="t">{nameOf(state, id)}</div></button>
          <button className="btn mini" aria-label={`Remove ${nameOf(state, id)}`} onClick={() => onRemove(id)}>Remove</button>
        </div>
      ))}
    </div>
  )
}

function NewEvent({ groupId }: { groupId: string | null }) {
  const { update, go } = useStore()
  const [name, setName] = useState('')
  const add = () => {
    let made: string | null = null
    if (update((s) => {
      const { state, event } = createEvent(s, { name, groupId })
      made = event.id
      return state
    }, `${name.trim()} added`) && made) go('event', made)
  }
  return (
    <div className="card">
      <b>New event</b>
      {groupId && <p className="sub">Starts with the group's members. Change them on the event's page.</p>}
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <input className="i" aria-label="Event name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn mini" disabled={!name.trim()} onClick={add}>Add</button>
      </div>
    </div>
  )
}

export function EventsScreen() {
  const { state, go, update } = useStore()
  const [name, setName] = useState('')
  const groups = [...state.groups].sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt))
  const standalone = state.events.filter((e) => e.groupId === null)
  const add = () => {
    let made: string | null = null
    if (update((s) => {
      const { state: next, group } = createGroup(s, name)
      made = group.id
      return next
    }, `${name.trim()} added`) && made) go('group', made)
  }
  return (
    <div className="scroll">
      <Header title="Groups and events" />
      <div className="sec"><h3>Groups</h3></div>
      {groups.length ? (
        <div className="panel">
          {groups.map((g) => {
            const count = state.events.filter((e) => e.groupId === g.id).length
            return (
              <button key={g.id} className="row" onClick={() => go('group', g.id)}>
                <span className="m"><div className="t">{g.name}</div><div className="s">{g.memberIds.length} members · {count} {count === 1 ? 'event' : 'events'}</div></span>
                {g.archivedAt && <span className="pill">Archived</span>}
              </button>
            )
          })}
        </div>
      ) : <p className="empty">No groups yet. A group holds people and the events they share, such as a trip with several outings.</p>}
      <div className="card">
        <b>New group</b>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input className="i" aria-label="Group name" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn mini" disabled={!name.trim()} onClick={add}>Add</button>
        </div>
      </div>
      <div className="sec"><h3>Events on their own</h3></div>
      {standalone.length ? <EventRows events={standalone} /> : <p className="empty">None yet.</p>}
      <NewEvent groupId={null} />
      {state.people.length === 0 && <p className="sub">Members come from People. Typing a new name adds them there.</p>}
      <p className="sub">Shared expenses and settling up arrive in a later update.</p>
      <button className="btn alt" onClick={() => go('people')}>People</button>
    </div>
  )
}

export function GroupScreen() {
  const { state, route, update, back } = useStore()
  const group = state.groups.find((g) => g.id === route.id)
  const [name, setName] = useState(group?.name ?? '')
  if (!group) return <Missing />
  const events = state.events.filter((e) => e.groupId === group.id)
  return (
    <div className="scroll">
      <Header title={group.name} right={group.archivedAt ? <span className="pill">Archived</span> : undefined} />
      <div className="sec"><h3>Members</h3></div>
      <p className="sub">You are always in it. Removing someone here keeps them in events they were part of.</p>
      <Members ids={group.memberIds} onRemove={(id) => update((s) => removeGroupMember(s, group.id, id), 'Removed from the group')} />
      <AddMember id="gmember" onAdd={(s, id) => addGroupMember(s, group.id, id)} />
      <div className="sec"><h3>Events</h3></div>
      {events.length ? <EventRows events={events} /> : <p className="empty">No events in this group yet.</p>}
      <NewEvent groupId={group.id} />
      <div className="card">
        <b>Rename</b>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input className="i" aria-label="New group name" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn mini" disabled={!name.trim() || name.trim() === group.name} onClick={() => update((s) => renameGroup(s, group.id, name), 'Renamed')}>Save</button>
        </div>
      </div>
      {group.archivedAt
        ? <button className="btn alt" onClick={() => update((s) => unarchiveGroup(s, group.id), 'Unarchived')}>Unarchive</button>
        : <button className="btn alt" onClick={() => update((s) => archiveGroup(s, group.id, localDate()), 'Archived')}>Archive</button>}
      {events.length === 0 && <button className="btn alt" onClick={() => { if (update((s) => deleteGroup(s, group.id), 'Group deleted')) back() }}>Delete group</button>}
    </div>
  )
}

export function EventScreen() {
  const { state, route, update, back, go } = useStore()
  const event = state.events.find((e) => e.id === route.id)
  const [name, setName] = useState(event?.name ?? '')
  const [start, setStart] = useState(event?.startDate ?? '')
  const [end, setEnd] = useState(event?.endDate ?? '')
  const [budget, setBudget] = useState(event?.budget ? String(event.budget / 100) : '')
  if (!event) return <Missing />
  const group = event.groupId ? state.groups.find((g) => g.id === event.groupId) : undefined
  const budgetPaise = budget.trim() ? parseRupees(budget) : null
  const save = () => update((s) => editEvent(s, event.id, { name, startDate: start || null, endDate: end || null, budget: budgetPaise }), 'Saved')
  const hint = (picked: Picked) => {
    if (!group) return null
    if (!picked.personId) return `Adding ${picked.name.trim()} also adds them to ${group.name}`
    return groupAdds(state, group.id, [picked.personId]).length ? `Adding ${nameOf(state, picked.personId)} also adds them to ${group.name}` : null
  }
  return (
    <div className="scroll">
      <Header title={event.name} right={event.archivedAt ? <span className="pill">Archived</span> : undefined} />
      {group ? <button className="btn mini" onClick={() => go('group', group.id)}>In {group.name}</button> : <p className="sub">On its own, not in a group.</p>}
      <div className="sec"><h3>Members</h3></div>
      <p className="sub">You are always in it.</p>
      <Members ids={event.memberIds} onRemove={(id) => update((s) => removeEventMember(s, event.id, id), 'Removed from the event')} />
      <AddMember id="emember" hint={hint} onAdd={(s, id) => addEventMember(s, event.id, id)} />
      <div className="card">
        <b>Details</b>
        <label className="f" htmlFor="ename">Name</label><input className="i" id="ename" value={name} onChange={(e) => setName(e.target.value)} />
        <label className="f" htmlFor="estart">Start, optional</label><input className="i" id="estart" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        <label className="f" htmlFor="eend">End, optional</label><input className="i" id="eend" type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
        <label className="f" htmlFor="ebudget">Budget in ₹, optional</label><input className="i" id="ebudget" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} />
        {event.budget !== null && <p className="sub">Now {formatInr(event.budget)}.</p>}
        <button className="btn alt" disabled={!name.trim() || (budget.trim() !== '' && budgetPaise === null)} onClick={save}>Save details</button>
      </div>
      <label className="check"><input type="checkbox" checked={event.simplify} onChange={(e) => update((s) => editEvent(s, event.id, { simplify: e.target.checked }))} /> Simplify who pays whom when settling</label>
      {event.archivedAt
        ? <button className="btn alt" onClick={() => update((s) => unarchiveEvent(s, event.id), 'Unarchived')}>Unarchive</button>
        : <button className="btn alt" onClick={() => update((s) => archiveEvent(s, event.id, localDate()), 'Archived')}>Archive</button>}
      <button className="btn alt" onClick={() => { if (update((s) => deleteEvent(s, event.id), 'Event deleted')) back() }}>Delete event</button>
    </div>
  )
}
