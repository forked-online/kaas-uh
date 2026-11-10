import { useState } from 'react'
import { localDate } from '../domain/dates'
import { balances, addSharedExpense, editSharedExpense, groupSummary, myShare, deleteSharedExpense } from '../domain/shared'
import {
  addEventMember, addGroupMember, archiveEvent, archiveGroup, createEvent, createGroup, deleteEvent, deleteGroup, editEvent, groupAdds,
  removeEventMember, removeGroupMember, renameGroup, unarchiveEvent, unarchiveGroup,
} from '../domain/events'
import { formatInr, parseRupees } from '../domain/money'
import { linkPerson, personLabel } from '../domain/people'
import type { AppState, GroupEvent, SharedExpense } from '../domain/types'
import { useStore } from '../store/AppStore'
import { Missing } from './moneyScreens'
import { Header } from './parts'
import { PersonPicker, type Picked } from './peopleScreens'
import { CategoryGrid, Segment } from './parts'
import { addSettlement, settlementPlan } from '../domain/settlements'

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

function SharedExpenseForm({ event, expense, onCancel, onSaved }: { event: GroupEvent; expense?: SharedExpense; onCancel: () => void; onSaved: () => void }) {
  const { state, update } = useStore()
  const participants = [...new Set(['me', ...event.memberIds, ...(expense ? [expense.paidBy, ...expense.shares.map((x) => x.who)] : [])])]
  const [total, setTotal] = useState(expense ? (expense.total / 100).toFixed(2) : '')
  const [paidBy, setPaidBy] = useState(expense?.paidBy ?? 'me')
  const [method, setMethod] = useState<SharedExpense['method']>(expense?.method ?? 'equal')
  const [selected, setSelected] = useState<string[]>(expense?.shares.map((x) => x.who) ?? participants)
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(expense?.shares.map((x) => [x.who, (x.amount / 100).toFixed(2)]) ?? []))
  const [weights, setWeights] = useState<Record<string, string>>(() => Object.fromEntries(expense?.shares.map((x) => [x.who, String(x.weight ?? 1)]) ?? []))
  const [date, setDate] = useState(expense?.date ?? localDate())
  const [payee, setPayee] = useState(expense?.payee ?? '')
  const [note, setNote] = useState(expense?.note ?? '')
  const [categoryId, setCategoryId] = useState(
    (expense?.txnId ? state.txns.find((t) => t.id === expense.txnId)?.categoryId : undefined) ??
    state.categories.find((x) => x.id === 'food' && x.kind === 'out')?.id ?? state.categories.find((x) => x.kind === 'out')?.id ?? '',
  )
  const totalPaise = parseRupees(total)
  const checked = selected.filter((id) => participants.includes(id))
  const save = () => {
    if (totalPaise === null) return
    const rows = checked.map((who) => ({
      who,
      ...(method === 'exact' ? { amount: parseRupees(amounts[who] ?? '') ?? -1 } : {}),
      ...(method === 'shares' ? { weight: Number(weights[who]) } : {}),
    }))
    const input = { eventId: event.id, paidBy, total: totalPaise, date, payee, note, method, categoryId, participants: rows }
    const ok = update((s) => expense ? editSharedExpense(s, expense.id, input) : addSharedExpense(s, input).state, expense ? 'Shared expense saved' : 'Shared expense added')
    if (ok) onSaved()
  }
  const toggle = (who: string) => setSelected((ids) => ids.includes(who) ? ids.filter((id) => id !== who) : [...ids, who])
  const peopleNames = (who: string) => who === 'me' ? 'You' : nameOf(state, who)
  return (
    <div className="card">
      <b>{expense ? 'Edit shared expense' : 'Add shared expense'}</b>
      <label className="f" htmlFor="shared-total">Whole bill in ₹</label><input className="i" id="shared-total" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} />
      <label className="f" htmlFor="shared-payer">Who paid?</label>
      <select className="i" id="shared-payer" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>{participants.map((id) => <option key={id} value={id}>{peopleNames(id)}</option>)}</select>
      <label className="f">Split</label>
      <Segment value={method} options={[[ 'equal', 'Equal'], ['exact', 'Exact ₹'], ['shares', 'By shares']]} onChange={setMethod} />
      <div className="panel" style={{ marginTop: 8 }}>
        {participants.map((who) => {
          const share = expense?.shares.find((x) => x.who === who)
          return <div className="row" key={who}>
            <label className="m"><input type="checkbox" checked={checked.includes(who)} onChange={() => toggle(who)} /> {peopleNames(who)}</label>
            {checked.includes(who) && method === 'exact' && <input className="i" aria-label={`${peopleNames(who)} amount in rupees`} inputMode="decimal" value={amounts[who] ?? (share ? (share.amount / 100).toFixed(2) : '')} onChange={(e) => setAmounts((a) => ({ ...a, [who]: e.target.value }))} />}
            {checked.includes(who) && method === 'shares' && <input className="i" aria-label={`${peopleNames(who)} shares`} inputMode="numeric" value={weights[who] ?? String(share?.weight ?? 1)} onChange={(e) => setWeights((a) => ({ ...a, [who]: e.target.value }))} />}
          </div>
        })}
      </div>
      <label className="f" htmlFor="shared-date">Date</label><input className="i" id="shared-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <label className="f" htmlFor="shared-payee">Where / what</label><input className="i" id="shared-payee" value={payee} onChange={(e) => setPayee(e.target.value)} />
      <label className="f" htmlFor="shared-note">Note, optional</label><input className="i" id="shared-note" value={note} onChange={(e) => setNote(e.target.value)} />
      {checked.includes('me') && <><label className="f">Your spending category</label><CategoryGrid kind="out" value={categoryId} onChange={setCategoryId} /></>}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}><button className="btn" disabled={totalPaise === null || totalPaise <= 0 || checked.length === 0} onClick={save}>{expense ? 'Save changes' : 'Add expense'}</button><button className="btn alt" onClick={onCancel}>Cancel</button></div>
    </div>
  )
}

function SharedExpenseRows({ event }: { event: GroupEvent }) {
  const { state, update } = useStore()
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const items = state.sharedExpenses.filter((x) => x.eventId === event.id).sort((a, b) => b.date.localeCompare(a.date))
  const summary = balances(state, { eventId: event.id })
  const members = [...new Set([...summary.net.keys(), ...summary.withMe.keys()])].filter((id) => id !== 'me')
  const label = (id: string) => id === 'me' ? 'You' : nameOf(state, id)
  return <>
    <div className="sec"><h3>Shared expenses</h3></div>
    {members.length > 0 && <div className="panel">{members.map((id) => {
      const amount = summary.withMe.get(id) ?? 0
      return <div className="row" key={id}><span className="m"><div className="t">{label(id)}</div><div className="s">{amount >= 0 ? 'Owes you' : 'You owe'}</div></span><b>{formatInr(Math.abs(amount))}</b></div>
    })}</div>}
    {items.length ? <div className="panel">{items.map((x) => <div className="row" key={x.id}>
      <span className="m"><div className="t">{x.payee || x.note || 'Shared expense'}</div><div className="s">{x.date} · {label(x.paidBy)} paid · your share {formatInr(myShare(x))} of {formatInr(x.total)}</div></span>
      <span style={{ display: 'flex', gap: 6 }}><button className="btn mini" onClick={() => setEditing(x.id)}>Edit</button><button className="btn mini" aria-label={`Delete ${x.payee || 'shared expense'}`} onClick={() => { if (window.confirm('Delete this whole shared expense and your spending entry?')) update((s) => deleteSharedExpense(s, x.id), 'Shared expense deleted') }}>Delete</button></span>
    </div>)}</div> : <p className="empty">No shared expenses yet. Add a bill paid by you or a member.</p>}
    {editing === 'new' && <SharedExpenseForm event={event} onCancel={() => setEditing(null)} onSaved={() => setEditing(null)} />}
    {typeof editing === 'string' && editing !== 'new' && <SharedExpenseForm key={editing} event={event} expense={items.find((x) => x.id === editing)} onCancel={() => setEditing(null)} onSaved={() => setEditing(null)} />}
    {editing === null && <button className="btn alt" onClick={() => setEditing('new')}>Add shared expense</button>}
  </>
}

function SettlementPanel({ groupId, event }: { groupId: string | null; event?: GroupEvent }) {
  const { state, update } = useStore()
  const scope = event ? { eventId: event.id } : groupId ? { groupId } : {}
  const plan = settlementPlan(state, scope)
  const groupEvents = groupId ? state.events.filter((x) => x.groupId === groupId) : []
  const groupModeBlocked = !event && groupEvents.some((x) => !x.simplify)
  const label = (id: string) => id === 'me' ? 'You' : nameOf(state, id)
  const history = state.settlements.filter((x) => event ? x.eventId === event.id : x.groupId === groupId)
    .sort((a, b) => b.date.localeCompare(a.date))
  return <>
    <div className="sec"><h3>Settle up</h3></div>
    {groupModeBlocked ? <p className="hint">At least one event keeps the original payers. Settle each event on its page.</p> : plan.length ? <div className="panel">{plan.map((x) => <div className="row" key={`${x.from}-${x.to}`}>
      <span className="m"><div className="t">{label(x.from)} pays {label(x.to)}</div><div className="s">Suggested transfer</div></span>
      <b>{formatInr(x.amount)}</b>
      <button className="btn mini" aria-label={`Record ${label(x.from)} paying ${label(x.to)}`} onClick={() => update((s) => addSettlement(s, { groupId, eventId: event?.id ?? null, ...x, date: localDate(), note: '' }), 'Settlement recorded')}>Record</button>
    </div>)}</div> : <p className="empty">Everyone is settled up.</p>}
    {history.length > 0 && <><div className="sec"><h3>Recorded payments</h3></div><div className="panel">{history.map((x) => <div className="row" key={x.id}><span className="m"><div className="t">{label(x.from)} paid {label(x.to)}</div><div className="s">{x.date}{x.note ? ` · ${x.note}` : ''}</div></span><b>{formatInr(x.amount)}</b></div>)}</div></>}
  </>
}

function GroupSummary({ groupId }: { groupId: string }) {
  const { state, go } = useStore()
  const summary = groupSummary(state, groupId)
  const name = (id: string) => state.people.find((p) => p.id === id)?.name ?? 'Someone'
  const category = (id: string) => state.categories.find((c) => c.id === id)?.name ?? 'Other'
  return <>
    <div className="sec"><h3>Group totals</h3></div>
    <div className="card"><b>Whole group: {formatInr(summary.total)}</b><p className="sub">Your spending share: {formatInr(summary.myShare)}</p></div>
    {summary.byEvent.length > 0 && <div className="panel">{summary.byEvent.map((x) => {
      const event = state.events.find((e) => e.id === x.eventId)
      return <button className="row" key={x.eventId} onClick={() => go('event', x.eventId)}><span className="m"><div className="t">{event?.name ?? 'Event'}</div><div className="s">Your share {formatInr(x.myShare)}</div></span><b>{formatInr(x.total)}</b></button>
    })}</div>}
    {summary.byMember.length > 0 && <><div className="sec"><h3>By member share</h3></div><div className="panel">{summary.byMember.map((x) => <div className="row" key={x.personId}><span className="m">{name(x.personId)}</span><b>{formatInr(x.share)}</b></div>)}</div></>}
    {summary.byCategory.length > 0 && <><div className="sec"><h3>Your share by category</h3></div><div className="panel">{summary.byCategory.map((x) => <div className="row" key={x.categoryId}><span className="m">{category(x.categoryId)}</span><b>{formatInr(x.amount)}</b></div>)}</div></>}
  </>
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
      <GroupSummary groupId={group.id} />
      <NewEvent groupId={group.id} />
      <SettlementPanel groupId={group.id} />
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
      <SharedExpenseRows event={event} />
      {(!group || !event.simplify) && <SettlementPanel groupId={group?.id ?? null} event={event} />}
      <button className="btn alt" onClick={() => { if (update((s) => deleteEvent(s, event.id), 'Event deleted')) back() }}>Delete event</button>
    </div>
  )
}
