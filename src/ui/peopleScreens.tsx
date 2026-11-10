import { useState } from 'react'
import { localDate } from '../domain/dates'
import { debtLeft } from '../domain/ledger'
import { membershipsOf } from '../domain/events'
import { formatInr } from '../domain/money'
import { personShared } from '../domain/shared'
import { addPerson, archivePerson, findPeople, mergePeople, mergeSuggestions, personLabel, personTotals, renamePerson, unarchivePerson } from '../domain/people'
import { useStore } from '../store/AppStore'
import { Missing } from './moneyScreens'
import { DebtRow, Header, initials } from './parts'

export interface Picked { personId: string | null; name: string }

/** Search saved people, or keep the typed name to add a new one. Archived people are never offered. */
export function PersonPicker({ value, onChange, placeholder, id = 'person' }: { value: Picked; onChange: (value: Picked) => void; placeholder?: string; id?: string }) {
  const { state } = useStore()
  const typed = value.name.trim()
  const matches = findPeople(state, typed).slice(0, 8)
  const exact = matches.some((p) => p.name.toLowerCase() === typed.toLowerCase())
  return (
    <>
      <input className="i" id={id} value={value.name} placeholder={placeholder} autoComplete="off" onChange={(e) => onChange({ personId: null, name: e.target.value })} />
      <div className="chips">
        {matches.map((p) => (
          <button key={p.id} className={`chip ${value.personId === p.id ? 'on' : ''}`} aria-pressed={value.personId === p.id} onClick={() => onChange({ personId: p.id, name: p.name })}>{personLabel(state, p)}</button>
        ))}
        {typed && !exact && <button className={`chip ${value.personId === null ? 'on' : ''}`} onClick={() => onChange({ personId: null, name: typed })}>Add {typed}</button>}
      </div>
    </>
  )
}

export function PeopleScreen() {
  const { state, go, update } = useStore()
  const [search, setSearch] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const shown = findPeople(state, search, true)
  const suggestions = mergeSuggestions(state)
  const add = () => {
    if (update((s) => addPerson(s, name, phone || null), `${name.trim()} added`)) {
      setName('')
      setPhone('')
    }
  }
  return (
    <div className="scroll">
      <Header title="People" />
      {suggestions.length > 0 && (
        <div className="card" role="status">
          <b>{suggestions.length} possible {suggestions.length === 1 ? 'duplicate' : 'duplicates'} to review</b>
          <p className="sub">Merging moves the debts to the kept name. Past entries keep the name they were logged with.</p>
          {suggestions.slice(0, 20).map(({ keep, drop }) => (
            <div key={`${keep.id}/${drop.id}`} className="row">
              <span className="m"><div className="t">{personLabel(state, drop)} → {personLabel(state, keep)}</div></span>
              <button className="btn mini" onClick={() => update((s) => mergePeople(s, keep.id, drop.id), `Merged into ${keep.name}`)}>Apply</button>
            </div>
          ))}
        </div>
      )}
      <input className="i" aria-label="Search people" placeholder="Search by name or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
      {shown.length ? (
        <div className="panel" style={{ marginTop: 10 }}>
          {shown.map((p) => {
            const totals = personTotals(state, p.id)
            return (
              <button key={p.id} className="row" onClick={() => go('person', p.id)}>
                <span className="av">{initials(p.name)}</span>
                <span className="m"><div className="t">{personLabel(state, p)}</div><div className="s">{totals.debts} {totals.debts === 1 ? 'debt' : 'debts'}</div></span>
                {p.archivedAt ? <span className="pill">Archived</span> : totals.left > 0 && <span className="a">{formatInr(totals.left)}</span>}
              </button>
            )
          })}
        </div>
      ) : <p className="empty">{search ? 'Nobody matches.' : 'No people yet. They are added when you add a debt, or here.'}</p>}
      <div className="card">
        <b>Add a person</b>
        <label className="f" htmlFor="pname">Name</label><input className="i" id="pname" value={name} onChange={(e) => setName(e.target.value)} />
        <label className="f" htmlFor="pphone">Phone, optional</label><input className="i" id="pphone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <button className="btn alt" disabled={!name.trim()} onClick={add}>Add person</button>
      </div>
    </div>
  )
}

export function PersonScreen() {
  const { state, route, update } = useStore()
  const person = state.people.find((p) => p.id === route.id)
  const [name, setName] = useState(person?.name ?? '')
  if (!person) return <Missing />
  const totals = personTotals(state, person.id)
  const shared = personShared(state, person.id)
  const debts = state.debts.filter((d) => d.personId === person.id)
  const open = debts.filter((d) => debtLeft(d) > 0)
  return (
    <div className="scroll">
      <Header title={personLabel(state, person)} right={person.archivedAt ? <span className="pill">Archived</span> : undefined} />
      <div className="bigamt" style={{ marginTop: 0 }}>{formatInr(Math.abs(totals.combined))}</div>
      <p className="sub" style={{ margin: 0 }}>{totals.combined >= 0 ? 'they owe you overall' : 'you owe them overall'} · debt balance {formatInr(totals.left)} · shared balance {formatInr(totals.shared)}.</p>
      {(shared.byEvent.length > 0 || shared.byGroup.length > 0) && <><div className="sec"><h3>Shared balances</h3></div><div className="panel">
        {shared.byGroup.map((x) => {
          const group = state.groups.find((g) => g.id === x.groupId)
          return <div className="row" key={`group-${x.groupId}`}><span className="m"><div className="t">{group?.name ?? 'Group'}</div><div className="s">Group balance · {x.amount >= 0 ? 'Owes you' : 'You owe'}</div></span><b>{formatInr(Math.abs(x.amount))}</b></div>
        })}
        {shared.byEvent.map((x) => {
          const event = state.events.find((e) => e.id === x.eventId)
          return <div className="row" key={`event-${x.eventId}`}><span className="m"><div className="t">{event?.name ?? 'Event'}</div><div className="s">{x.amount >= 0 ? 'Owes you' : 'You owe'}</div></span><b>{formatInr(Math.abs(x.amount))}</b></div>
        })}
      </div></>}
      {person.phone && <p className="sub">Phone {person.phone}</p>}
      <div className="sec"><h3>Debts</h3></div>
      {open.length > 0 && <div className="panel">{open.map((d) => <DebtRow key={d.id} debt={d} />)}</div>}
      {debts.length > open.length && <p className="sub">{debts.length - open.length} settled {debts.length - open.length === 1 ? 'debt' : 'debts'}.</p>}
      {debts.length === 0 && <p className="empty">No debts with {person.name}.</p>}
      <Memberships personId={person.id} />
      <div className="card">
        <b>Rename</b>
        <p className="sub">Their debts show the new name. Past entries keep the name they were logged with.</p>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input className="i" aria-label="New name" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn mini" disabled={!name.trim() || name.trim() === person.name} onClick={() => update((s) => renamePerson(s, person.id, name), 'Renamed')}>Save</button>
        </div>
      </div>
      {person.archivedAt
        ? <button className="btn alt" onClick={() => update((s) => unarchivePerson(s, person.id), 'Back in pickers')}>Unarchive</button>
        : <button className="btn alt" onClick={() => update((s) => archivePerson(s, person.id, localDate()), 'Archived. Hidden from pickers')}>Archive</button>}
    </div>
  )
}

function Memberships({ personId }: { personId: string }) {
  const { state, go } = useStore()
  const { groups, events } = membershipsOf(state, personId)
  if (!groups.length && !events.length) return null
  return (
    <>
      <div className="sec"><h3>Groups and events</h3></div>
      <div className="panel">
        {groups.map((g) => <button key={g.id} className="row" onClick={() => go('group', g.id)}><span className="m"><div className="t">{g.name}</div><div className="s">Group{g.archivedAt ? ' · archived' : ''}</div></span></button>)}
        {events.map((e) => <button key={e.id} className="row" onClick={() => go('event', e.id)}><span className="m"><div className="t">{e.name}</div><div className="s">Event{e.archivedAt ? ' · archived' : ''}</div></span></button>)}
      </div>
    </>
  )
}
