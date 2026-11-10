import { useState } from 'react'
import { addCycle, addDays, dayOf, formatDate, formatMonth, localDate, monthOf, shiftMonth, diffDays } from '../domain/dates'
import { calendarDays, noSpendStreaks } from '../domain/calendar'
import {
  addDebt, addSubscription, categorySpend, debtLeft, debtLent, deleteDebt, markAsked, monthlyCost, monthTotals, moveReminder, openDebts, paySubscription, recordRepayment,
  removeSubscription, settledDebts, skipSubscription, subscriptionStatus, toggleSubscription,
} from '../domain/ledger'
import { formatInr, parseRupees } from '../domain/money'
import { MONTHLY_PAYMENTS } from '../domain/recurring'
import {
  dismissSubscriptionSuggestion, markSubscriptionReview, priceChanges, REVIEW_EVERY_DAYS,
  subscriptionReview, subscriptionSuggestions, subscriptionWatch, yearlyCost,
} from '../domain/subscriptions'
import type { Cycle } from '../domain/types'
import { shareText } from '../native/files'
import { useStore } from '../store/AppStore'
import { Missing } from './moneyScreens'
import { PersonPicker, type Picked } from './peopleScreens'
import { CategoryGrid, DebtRow, Header, Icon, initials, Segment, SubRow, subscriptionLabel, Tabs, TxnRow } from './parts'

export function SubsScreen() {
  const { state, go, update } = useStore()
  const active = state.subs.filter((x) => x.active)
  const total = active.reduce((a, x) => a + monthlyCost(x), 0)
  const sorted = [...state.subs].sort((a, b) => Number(b.active) - Number(a.active) || a.next.localeCompare(b.next))
  const watch = subscriptionWatch(state)
  const shown = watch.suggestions.slice(0, 20)
  const thin = watch.thin.slice(0, 3)
  return (
    <>
      <div className="scroll navpad">
        <Header title="Subscriptions" backButton={false} right={<button className="btn mini" onClick={() => go('addSub')}>Add</button>} />
        <div className="hero">
          <div className="lbl">Costs you each month</div>
          <div className="big" style={{ marginBottom: 4 }}>{formatInr(total)}</div>
          <div className="sub">{formatInr(active.reduce((a, x) => a + (x.cycle === 'Yearly' ? x.amount : x.amount * 12), 0))} a year across {active.length} active. Yearly plans are averaged.</div>
        </div>
        {(watch.missed.length > 0 || watch.priceChanges.length > 0) && (
          <>
            <div className="sec"><h3>Needs a look</h3></div>
            <div className="panel">
              {watch.missed.map((m) => (
                <button key={`missed-${m.subscriptionId}`} className="row" onClick={() => go('sub', m.subscriptionId)}>
                  <span className="m"><div className="t">{m.name}</div><div className="s">No payment seen since {formatDate(m.expected)}</div></span>
                  <span className="pill due">{m.daysLate} day{m.daysLate === 1 ? '' : 's'} late</span>
                </button>
              ))}
              {watch.priceChanges.map((p) => (
                <button key={`price-${p.subscriptionId}`} className="row" onClick={() => go('sub', p.subscriptionId)}>
                  <span className="m"><div className="t">{p.name}</div><div className="s">Price {p.newAmount > p.oldAmount ? 'rose' : 'fell'} on {formatDate(p.date)}</div></span>
                  <span style={{ textAlign: 'right' }}><div className="a">{formatInr(p.newAmount)}</div><span className="pill warn">was {formatInr(p.oldAmount)}</span></span>
                </button>
              ))}
            </div>
          </>
        )}
        {watch.review.due && (
          <button className="smallbatch" onClick={() => go('subReview')}>
            <span style={{ flex: 1 }}><b>Still using all of these?</b> {formatInr(watch.review.yearly)} a year across {watch.review.items.length}. Take a look before the next charge.</span>
            <Icon name="next" size={18} />
          </button>
        )}
        {shown.length > 0 && (
          <>
            <div className="sec"><h3>Looks like a subscription</h3></div>
            {shown.map((x) => (
              <div className="card" key={x.key}>
                <b>{x.payee}</b>
                <p className="sub">{formatInr(x.amount)} {x.cycle.toLowerCase()}, {x.count} charges, last {formatDate(x.lastDate)}. Kaasu has not added it.</p>
                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  <button className="btn" style={{ margin: 0 }} onClick={() => go('addSub', x.key)}>Add it</button>
                  <button className="btn alt" style={{ margin: 0 }} onClick={() => update((s) => dismissSubscriptionSuggestion(s, x.key), 'Not now')}>Not now</button>
                </div>
              </div>
            ))}
            {watch.suggestions.length > shown.length && <p className="sub">And {watch.suggestions.length - shown.length} more. They stay here until the pattern changes.</p>}
          </>
        )}
        {thin.length > 0 && (
          <div className="hint">
            <b>Too little history to judge:</b> {thin.map((x) => `${x.payee} has ${x.count} charges about ${x.intervalDays} days apart`).join('; ')}.
            {watch.thin.length > thin.length ? ` And ${watch.thin.length - thin.length} more.` : ''} A monthly suggestion needs {MONTHLY_PAYMENTS} similar charges.
          </div>
        )}
        {watch.suggestions.length === 0 && watch.thin.length === 0 && (
          <p className="sub">{watch.considered < MONTHLY_PAYMENTS ? 'Kaasu needs a few payments before it can spot a repeat.' : 'No new subscriptions spotted. Kaasu needs three similar charges about a month apart, or two a year apart.'}</p>
        )}
        {sorted.length ? <div className="panel">{sorted.map((x) => <SubRow key={x.id} sub={x} />)}</div> : <p className="empty">No subscriptions yet. Add one to catch its charges automatically.</p>}
      </div>
      <Tabs />
    </>
  )
}

export function SubScreen() {
  const { state, route, update, back } = useStore()
  const sub = state.subs.find((x) => x.id === route.id)
  if (!sub) return <Missing />
  const history = state.txns.filter((t) => t.subscriptionId === sub.id).sort((a, b) => b.date.localeCompare(a.date))
  const change = priceChanges(state).find((p) => p.subscriptionId === sub.id)
  const [label, tone] = subscriptionLabel(sub)
  return (
    <div className="scroll">
      <Header title={sub.name} />
      <div className="bigamt" style={{ marginTop: 0 }}>{formatInr(sub.amount)}</div>
      <p className="sub">{sub.cycle}, next charge {formatDate(sub.next)} · {formatInr(yearlyCost(sub))} a year <span className={`pill ${tone}`}>{label}</span></p>
      {change && (
        <div className="hint">
          <b>Price changed from {formatInr(change.oldAmount)} to {formatInr(change.newAmount)}</b> on {formatDate(change.date)}. The old amount stays on that entry.
        </div>
      )}
      {subscriptionStatus(sub) === 'late' && (
        <div className="hint">
          <b>No matching message since {formatDate(sub.next)}.</b> It may have gone through another account, or the payment may have failed.
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button className="btn mini" onClick={() => update((s) => paySubscription(s, sub.id), 'Logged as paid')}>Log as paid</button>
            <button className="btn mini alt" onClick={() => update((s) => skipSubscription(s, sub.id), 'Skipped this cycle')}>Skip this cycle</button>
          </div>
        </div>
      )}
      <div className="sec"><h3>Payments seen</h3></div>
      {history.length ? <div className="panel">{history.map((t) => <TxnRow key={t.id} txn={t} />)}</div> : <p className="empty">None yet. Kaasu looks for messages containing “{sub.match}”.</p>}
      <button className="btn alt" onClick={() => update((s) => toggleSubscription(s, sub.id))}>{sub.active ? 'Pause tracking' : 'Resume tracking'}</button>
      <button className="btn alt" style={{ marginTop: 8 }} onClick={() => { if (update((s) => removeSubscription(s, sub.id), 'Subscription removed')) back() }}>Remove subscription</button>
    </div>
  )
}

export function AddSubScreen() {
  const { state, route, update, back, toast } = useStore()
  const suggestion = route.id ? subscriptionSuggestions(state).find((x) => x.key === route.id) : undefined
  const today = localDate()
  const nextOn = (date: string, cycle: Cycle) => {
    let next = addCycle(date, cycle, dayOf(date))
    while (next <= today) next = addCycle(next, cycle, dayOf(date))
    return next
  }
  const [name, setName] = useState(suggestion?.payee ?? '')
  const [amount, setAmount] = useState(suggestion ? (suggestion.amount / 100).toFixed(suggestion.amount % 100 === 0 ? 0 : 2) : '')
  const [cycle, setCycle] = useState<Cycle>(suggestion?.cycle ?? 'Monthly')
  const [next, setNext] = useState(suggestion ? nextOn(suggestion.lastDate, suggestion.cycle) : '')
  const [match, setMatch] = useState(suggestion?.payee ?? '')
  const [categoryId, setCategoryId] = useState<string>('subs')
  const save = () => {
    const paise = parseRupees(amount)
    if (!name.trim()) return toast('Enter a name')
    if (paise === null) return toast('Enter a valid amount')
    if (!next) return toast('Choose the next charge date')
    if (update((s) => addSubscription(s, { name: name.trim(), amount: paise, cycle, next, categoryId, match }), 'Subscription saved')) back()
  }
  return (
    <>
      <div className="scroll">
        <Header title="Add subscription" />
        {suggestion && <div className="hint">Kaasu saw {suggestion.count} charges about {suggestion.intervalDays} days apart. Check the details, then save.</div>}
        <label className="f" htmlFor="sname">Name</label><input className="i" id="sname" value={name} onChange={(e) => setName(e.target.value)} />
        <label className="f" htmlFor="samt">Amount</label><input className="i big tnum" id="samt" inputMode="decimal" value={amount} placeholder="₹0" onChange={(e) => setAmount(e.target.value)} />
        <label className="f">Repeats</label><Segment value={cycle} options={[['Monthly', 'Monthly'], ['Yearly', 'Yearly']]} onChange={setCycle} />
        <label className="f" htmlFor="snext">Next charge</label><input className="i" id="snext" type="date" value={next} onChange={(e) => setNext(e.target.value)} />
        <label className="f" htmlFor="smatch">Word to look for in the message</label><input className="i" id="smatch" value={match} placeholder="netflix" onChange={(e) => setMatch(e.target.value)} />
        <label className="f">Category</label><CategoryGrid kind="out" value={categoryId} onChange={setCategoryId} />
      </div>
      <div className="dock"><button className="btn" onClick={save}>Save subscription</button></div>
    </>
  )
}

export function SubReviewScreen() {
  const { state, update, back, go } = useStore()
  const review = subscriptionReview(state)
  const today = localDate()
  const done = () => {
    if (update((s) => markSubscriptionReview(s, today), `Next review ${formatDate(addDays(today, REVIEW_EVERY_DAYS))}`)) back()
  }
  return (
    <div className="scroll">
      <Header title="Still using these?" />
      <div className="hero">
        <div className="lbl">These cost you</div>
        <div className="big" style={{ marginBottom: 4 }}>{formatInr(review.yearly)}</div>
        <div className="sub">a year across {review.items.length} active. Kaasu does not cancel anything: open one to pause or remove it.</div>
      </div>
      {review.items.length ? (
        <div className="panel">
          {review.items.map((item) => (
            <button key={item.subscriptionId} className="row" onClick={() => go('sub', item.subscriptionId)}>
              <span className="av">{initials(item.name)}</span>
              <span className="m"><div className="t">{item.name}</div><div className="s">{item.lastPaid ? `Last paid ${formatDate(item.lastPaid)}` : 'No payment seen yet'}</div></span>
              <span style={{ textAlign: 'right' }}><div className="a">{formatInr(item.yearly)}</div><span className="sub">a year</span></span>
            </button>
          ))}
        </div>
      ) : <p className="empty">No active subscriptions.</p>}
      <p className="sub">A yearly plan shows its own price. A monthly plan is multiplied by 12.</p>
      <button className="btn" disabled={review.items.length === 0} onClick={done}>Done. Ask again in {REVIEW_EVERY_DAYS} days</button>
    </div>
  )
}

export function DebtsScreen() {
  const { state, go } = useStore()
  const open = openDebts(state)
  const today = localDate()
  const done = settledDebts(state)
  return (
    <>
      <div className="scroll navpad">
        <Header title="Debts" backButton={false} right={<div style={{ display: 'flex', gap: 8 }}><button className="btn mini" onClick={() => go('people')}>People</button><button className="btn mini" onClick={() => go('events')}>Events</button><button className="btn mini" onClick={() => go('addDebt')}>Add</button></div>} />
        <div className="hero">
          <div className="lbl">Friends owe you</div>
          <div className="big" style={{ marginBottom: 4 }}>{formatInr(open.reduce((a, d) => a + debtLeft(d), 0))}</div>
          <div className="sub">{open.length} {open.length === 1 ? 'person' : 'people'}, {open.filter((d) => d.nextAsk <= today).length} to ask now</div>
        </div>
        {open.length ? <div className="panel">{open.map((d) => <DebtRow key={d.id} debt={d} />)}</div> : <p className="empty">Nobody owes you right now.</p>}
        {done.length > 0 && (
          <>
            <div className="sec"><h3>Settled</h3></div>
            <div className="panel">{done.map((d) => (
              <button key={d.id} className="row" onClick={() => go('debt', d.id)}>
                <span className="av">{initials(d.person)}</span>
                <span className="m"><div className="t">{d.person}</div><div className="s">{d.note}</div></span>
                <span className="pill ok">{formatInr(debtLent(d))} back</span>
              </button>
            ))}</div>
          </>
        )}
      </div>
      <Tabs />
    </>
  )
}

export function DebtScreen() {
  const { state, route, update, back, toast, go } = useStore()
  const [pick, setPick] = useState('')
  const [repay, setRepay] = useState('')
  const [confirming, setConfirming] = useState(false)
  const debt = state.debts.find((d) => d.id === route.id)
  if (!debt) return <Missing />
  const left = debtLeft(debt)
  const total = debtLent(debt)
  const today = localDate()
  const days = diffDays(debt.nextAsk, today)
  const message = `Hi ${debt.person.split(' ')[0]}, just checking on the ${formatInr(left)}${debt.note ? ` for ${debt.note}` : ''}. When could you send it?`
  const asked = (n: number) => update((s) => markAsked(s, debt.id, addDays(today, n)), `Next reminder ${formatDate(addDays(today, n))}`)
  const move = (date: string) => update((s) => moveReminder(s, debt.id, date), `Next reminder ${formatDate(date)}`)
  const addRepayment = () => {
    const paise = parseRupees(repay)
    if (paise === null) return toast('Enter a valid amount')
    if (update((s) => recordRepayment(s, debt.id, paise), paise === left ? 'Settled in full' : `${formatInr(paise)} recorded`)) setRepay('')
  }
  return (
    <div className="scroll">
      <Header title={debt.person} />
      {debt.personId && state.people.some((p) => p.id === debt.personId) && <button className="btn alt mini" style={{ marginBottom: 8 }} onClick={() => go('person', debt.personId ?? undefined)}>All of {debt.person}'s debts</button>}
      <div className="bigamt" style={{ marginTop: 0 }}>{formatInr(left)}</div>
      <p className="sub" style={{ margin: 0 }}>left of {formatInr(total)}{debt.note ? ` for ${debt.note}` : ''}</p>
      <div className="owed" role="img" aria-label="Repaid against remaining">
        {total - left > 0 && <i className="p" style={{ flex: total - left }} />}
        {left > 0 && <i className="h" style={{ flex: left }} />}
      </div>
      {left > 0 ? (
        <>
          <div className="card" style={{ marginTop: 14 }}>
            <b>{days <= 0 ? 'Time to ask' : `Next reminder ${formatDate(debt.nextAsk)}`}</b>
            <div className="sub">{days < 0 ? `Reminder was for ${formatDate(debt.nextAsk)}.` : days === 0 ? 'Reminder is today.' : `In ${days} day${days > 1 ? 's' : ''}.`} This is a nudge, not a deadline.</div>
            <div className="sms" style={{ marginTop: 12 }}>{message}</div>
            <button className="btn alt" style={{ marginTop: 8, padding: 11 }} onClick={() => void shareText(message).catch((cause: unknown) => toast(String(cause)))}>Send message</button>
            <label className="f">I asked. Remind me again in</label>
            <div className="chips">{([[3, '3 days'], [7, '1 week'], [14, '2 weeks'], [30, '1 month']] as const).map(([n, label]) => <button key={n} className="chip" onClick={() => asked(n)}>{label}</button>)}</div>
            <label className="f">Not now. Move the reminder to</label>
            <div className="chips">
              <button className="chip" onClick={() => move(addDays(today, 1))}>Tomorrow</button>
              <button className="chip" onClick={() => move(addDays(today, 7))}>Next week</button>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <input className="i" type="date" aria-label="Pick a reminder date" value={pick} onChange={(e) => setPick(e.target.value)} />
              <button className="btn mini" disabled={!pick} onClick={() => move(pick)}>Set date</button>
            </div>
          </div>
          <div className="card">
            <b>Record a repayment</b>
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <input className="i tnum" inputMode="decimal" aria-label="Amount repaid" value={repay} placeholder="₹ amount" onChange={(e) => setRepay(e.target.value)} />
              <button className="btn mini" onClick={addRepayment}>Add</button>
            </div>
          </div>
        </>
      ) : <div className="hint">Settled in full. No more reminders.</div>}
      <div className="sec"><h3>History</h3></div>
      <div className="panel">
        {[...debt.events].reverse().map((e, i) => (
          <div key={i} className="row">
            <span className="m"><div className="t" style={{ fontWeight: 600 }}>{{ lent: 'You lent', asked: 'You asked', repaid: 'Paid back' }[e.kind]}</div><div className="s">{formatDate(e.date)}</div></span>
            {e.amount !== undefined && <span className={`a ${e.kind === 'repaid' ? 'in' : ''}`}>{formatInr(e.amount)}</span>}
          </div>
        ))}
      </div>
      {confirming ? (
        <button className="btn" style={{ background: 'var(--out)', color: '#32100a' }} onClick={() => { if (update((s) => deleteDebt(s, debt.id), 'Debt deleted')) back() }}>Delete this debt and its entries</button>
      ) : <button className="btn alt" onClick={() => setConfirming(true)}>Delete debt</button>}
    </div>
  )
}

export function AddDebtScreen() {
  const { update, back, toast } = useStore()
  const today = localDate()
  const [person, setPerson] = useState<Picked>({ personId: null, name: '' })
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [date, setDate] = useState(today)
  const [askOn, setAskOn] = useState(addDays(today, 14))
  const save = () => {
    const paise = parseRupees(amount)
    if (!person.personId && !person.name.trim()) return toast('Enter who owes you')
    if (paise === null) return toast('Enter a valid amount')
    if (!date || !askOn) return toast('Choose both dates')
    if (update((s) => addDebt(s, { person: person.name, personId: person.personId, amount: paise, note, date, askOn }), 'Debt saved')) back()
  }
  return (
    <>
      <div className="scroll">
        <Header title="Add a debt" />
        <label className="f" htmlFor="dperson">Who owes you?</label><PersonPicker id="dperson" value={person} onChange={setPerson} />
        <label className="f" htmlFor="damt">Amount</label><input className="i big tnum" id="damt" inputMode="decimal" value={amount} placeholder="₹0" onChange={(e) => setAmount(e.target.value)} />
        <label className="f" htmlFor="dnote">What for</label><input className="i" id="dnote" value={note} onChange={(e) => setNote(e.target.value)} />
        <label className="f" htmlFor="ddate">Date lent</label><input className="i" id="ddate" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <label className="f" htmlFor="dask">Remind me to ask on</label><input className="i" id="dask" type="date" value={askOn} onChange={(e) => setAskOn(e.target.value)} />
        <p className="sub">There is no due date. Kaasu nudges you on this day, and you pick the next one after asking.</p>
      </div>
      <div className="dock"><button className="btn" onClick={save}>Save debt</button></div>
    </>
  )
}

export function InsightsScreen() {
  const { state, go } = useStore()
  const month = monthOf(localDate())
  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(month, i - 5)).map((m) => ({ month: m, spent: monthTotals(state, m).spent }))
  const max = Math.max(...months.map((m) => m.spent), 1)
  const { unlogged } = monthTotals(state, month)
  const budgets = state.categories
    .filter((c) => c.kind === 'out')
    .map((c) => ({ c, spent: categorySpend(state, c.id, month) }))
    .filter(({ c, spent }) => c.budget > 0 || spent > 0)
    .sort((a, b) => (b.c.budget ? b.spent / b.c.budget : 0) - (a.c.budget ? a.spent / a.c.budget : 0))
  return (
    <>
      <div className="scroll navpad">
        <Header title="Insights" backButton={false} />
        <div className="card">
          <b>Spending by month</b>
          <div className="cols">
            {months.map((m) => (
              <div key={m.month} className={m.month === month ? 'now' : ''}>
                <i style={{ height: Math.max((m.spent / max) * 80, 2) }} />
                {formatMonth(m.month).slice(0, 3)}
              </div>
            ))}
          </div>
          <p className="sub" style={{ margin: '10px 0 0' }}>This month so far: <b>{formatInr(months.at(-1)?.spent ?? 0)}</b></p>
        </div>
        {unlogged > 0 && <button className="smallbatch" onClick={() => go('review')}><span style={{ flex: 1 }}><b>{formatInr(unlogged)} still unlogged,</b> so these numbers are low</span><Icon name="next" size={18} /></button>}
        <div className="card">
          <b>Day by day</b>
          <p className="sub" style={{ margin: '6px 0 0' }}>A calendar shaded by daily spending, with no-spend streaks. Unlogged payments show hatched.</p>
          <button className="btn alt" onClick={() => go('calendar')}>Open calendar</button>
        </div>
        <div className="sec"><h3>{formatMonth(month)} by category</h3></div>
        {budgets.length ? (
          <div className="panel" style={{ padding: '6px 14px' }}>
            {budgets.map(({ c, spent }) => {
              const pct = c.budget ? (spent / c.budget) * 100 : 0
              return (
                <div key={c.id} style={{ padding: '10px 0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontWeight: 700 }}>{c.name}</span>
                    <span className="tnum sub">{formatInr(spent)}{c.budget ? ` of ${formatInr(c.budget)}` : ''}</span>
                  </div>
                  {c.budget > 0 && <div className="bar"><i style={{ width: `${Math.min(pct, 100)}%`, background: pct > 100 ? 'var(--out)' : c.color }} /></div>}
                </div>
              )
            })}
          </div>
        ) : <p className="empty">No spending yet. Set monthly budgets in Settings.</p>}
        <p className="sub">Money lent and repaid is left out of spending and income.</p>
      </div>
      <Tabs />
    </>
  )
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const weekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7

export function CalendarScreen() {
  const { state, go } = useStore()
  const today = localDate()
  const [month, setMonth] = useState(monthOf(today))
  const [picked, setPicked] = useState<string | null>(null)
  const days = calendarDays(state, month, today)
  const { spent, unlogged } = monthTotals(state, month)
  const streaks = noSpendStreaks(days, today)
  const noSpendDays = days.filter((d) => d.noSpend).length
  const max = Math.max(...days.map((d) => d.spent), 1)
  const day = days.find((d) => d.date === picked)
  const entries = day ? state.txns.filter((t) => t.date === day.date) : []
  const move = (by: number) => {
    setMonth(shiftMonth(month, by))
    setPicked(null)
  }
  return (
    <div className="scroll">
      <Header title="Calendar" />
      <div className="calnav">
        <button className="round" onClick={() => move(-1)} aria-label="Previous month"><Icon name="back" /></button>
        <b>{formatMonth(month)} {month.slice(0, 4)}</b>
        <button className="round" onClick={() => move(1)} aria-label="Next month"><Icon name="next" /></button>
      </div>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
          <b>{formatInr(spent)} spent</b>
          <span className="sub">{noSpendDays} no-spend day{noSpendDays === 1 ? '' : 's'}</span>
        </div>
        <p className="sub" style={{ margin: '6px 0 0' }}>
          {streaks.longest > 0 ? `Longest streak ${streaks.longest} day${streaks.longest === 1 ? '' : 's'}.` : 'No no-spend days yet.'}
          {month === monthOf(today) && streaks.current > 0 ? ` On a ${streaks.current}-day run now.` : ''}
        </p>
      </div>
      <div className="cal">
        {WEEKDAYS.map((label) => <span key={label} className="wd">{label}</span>)}
        {Array.from({ length: days.length ? weekday(days[0]!.date) : 0 }, (_, i) => <span key={`lead${i}`} />)}
        {days.map((d) => (
          <button
            key={d.date}
            className={`cal-day${d.spent > 0 ? ' spend' : ''}${d.unlogged > 0 ? ' unlogged' : ''}${d.tracked ? '' : ' before'}${d.date > today ? ' future' : ''}${picked === d.date ? ' on' : ''}`}
            style={{ '--k': Math.min(d.spent / max, 1) } as React.CSSProperties}
            aria-pressed={picked === d.date}
            aria-label={`${formatDate(d.date)}, ${d.spent > 0 ? `${formatInr(d.spent)} spent` : d.date > today ? 'no spending yet' : 'no spending'}${d.unlogged > 0 ? `, ${formatInr(d.unlogged)} unlogged` : ''}${d.tracked ? '' : ', before tracking began'}`}
            onClick={() => setPicked(picked === d.date ? null : d.date)}
          >
            {dayOf(d.date)}
            {d.noSpend && <i className="dot" />}
          </button>
        ))}
      </div>
      <div className="cal-legend">
        <span><i className="spend" />Spent</span>
        <span><i className="unlogged" />Not yet accounted for</span>
        <span><i className="before" />Before tracking began</span>
      </div>
      {unlogged > 0 && (
        <button className="smallbatch" onClick={() => go('review')}>
          <span style={{ flex: 1 }}><b>{formatInr(unlogged)} still unlogged.</b> A hatched day can't count as no-spend.</span>
          <Icon name="next" size={18} />
        </button>
      )}
      <div className="sec"><h3>{day ? formatDate(day.date) : 'Tap a day'}</h3></div>
      {day ? (
        <>
          {!day.tracked && <p className="sub">Before tracking began, so Kaasu did not see this day.</p>}
          {day.unlogged > 0 && <p className="sub">{formatInr(day.unlogged)} here is still unlogged.</p>}
          {entries.length ? <div className="panel">{entries.map((t) => <TxnRow key={t.id} txn={t} />)}</div> : <p className="empty">No entries.</p>}
        </>
      ) : <p className="empty">Tap a day to see what was spent.</p>}
    </div>
  )
}
