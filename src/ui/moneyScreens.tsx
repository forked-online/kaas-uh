import { useRef, useState } from 'react'
import { addCycle, formatDate, formatMonth, localDate, monthOf } from '../domain/dates'
import { billCandidates, setBillStatus } from '../domain/bills'
import { LONG_QUEUE, smsStatus } from '../domain/intake'
import {
  addCashTxn, addManualTxn, cashBalance, categoryOf, debtLeft, deleteTxn, ignoreMessage, linkRefund, logBatch, logMessage, monthTotals, openDebts, pendingMessages, refundCandidates, suggestDecision, updateTxn,
} from '../domain/ledger'
import { addDays } from '../domain/dates'
import { activeEvents } from '../domain/events'
import { addSharedExpense } from '../domain/shared'
import { addSettlement, settlementFromSms } from '../domain/settlements'
import { formatInr, parseRupees } from '../domain/money'
import { prettyPayee } from '../domain/parser'
import { MAX_QUICK_ADD, parseQuickAdd, type QuickAddResult } from '../domain/quickAdd'
import { subscriptionWatch } from '../domain/subscriptions'
import { mergeSuggestions } from '../domain/people'
import type { Decision, Direction, Message } from '../domain/types'
import { askNotificationPermission } from '../native/reminders'
import { SmsInbox } from '../native/smsInbox'
import { useStore } from '../store/AppStore'
import { BlockedSmsCard, CategoryGrid, DebtRow, Fab, Header, Icon, Segment, stateTxnsByDate, SubRow, Tabs, TxnRow } from './parts'
import { PersonPicker, type Picked } from './peopleScreens'

const SMALL_PAYMENT = 10000
const DOUBLE_TAP_MS = 350
const messageTime = (m: Message) => `${formatDate(localDate(new Date(m.receivedAt)))} at ${new Date(m.receivedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`

export function OnboardScreen() {
  const { update, tab, go, toast } = useStore()
  const [blocked, setBlocked] = useState(false)
  const finish = (smsEnabled: boolean) => {
    update((s) => ({ ...s, settings: { ...s.settings, onboarded: true, smsEnabled } }))
    tab('home')
  }
  const allow = async () => {
    try {
      if ((await SmsInbox.requestPermissions()).sms !== 'granted') {
        setBlocked(true)
        return
      }
      await askNotificationPermission()
      finish(true)
      go('smsSetup')
    } catch (cause) {
      toast(String(cause))
    }
  }
  return (
    <div className="scroll">
      <Header title="Catch every payment" backButton={false} />
      <p className="sub" style={{ fontSize: 15 }}>Kaasu reads bank and UPI messages, so a small payment never slips past you. Nothing is read until you choose a start point and the senders.</p>
      <div className="sms"><small>Example</small>Rs.50.00 debited from a/c XX4821 to raju.teastall@okaxis</div>
      <div className="hint" style={{ marginBottom: 16 }}><b>Then it asks:</b> ₹50 to Raju Teastall. What was this for?</div>
      <div className="card"><b>Stays on this phone</b><p className="sub" style={{ margin: '6px 0 0' }}>No account, no cloud and no internet permission. OTPs and personal messages are never saved.</p></div>
      {blocked && <BlockedSmsCard retry="tap Allow SMS access again" />}
      <button className="btn" onClick={() => void allow()}>Allow SMS access</button>
      <button className="btn alt" style={{ marginTop: 8 }} onClick={() => { void askNotificationPermission(); finish(false) }}>Log by hand instead</button>
    </div>
  )
}

export function HomeScreen() {
  const { state, go, tab, update } = useStore()
  const today = localDate()
  const month = monthOf(today)
  const upgrade = state.settings.lastUpgrade
  const upgradedCount = upgrade && typeof upgrade.changed === 'object' ? Object.values(upgrade.changed).reduce((a, n) => a + (Number.isSafeInteger(n) ? n : 0), 0) : 0
  const duplicates = upgrade ? mergeSuggestions(state).length : 0
  const { income, spent, unlogged } = monthTotals(state, month)
  const left = income - spent - unlogged
  const base = Math.max(income, spent + unlogged, 1)
  const pending = pendingMessages(state)
  const out = pending.filter((m) => m.type === 'out' && suggestDecision(state, m).kind !== 'cash').reduce((a, m) => a + m.amount, 0)
  const cameIn = pending.filter((m) => m.type === 'in').reduce((a, m) => a + m.amount, 0)
  const due = openDebts(state).filter((d) => d.nextAsk <= today)
  const soon = state.subs.filter((x) => x.active && x.next <= addDays(today, 10)).sort((a, b) => a.next.localeCompare(b.next)).slice(0, 3)
  const recent = stateTxnsByDate(state).slice(0, 4)
  const cash = cashBalance(state)
  const lastCash = state.txns.filter((t) => t.cashKind).map((t) => t.date).sort().at(-1)
  const status = smsStatus(state)
  const newSenders = status === 'on' ? state.settings.pendingSenders.length : 0
  const watch = subscriptionWatch(state)
  const attention = new Set([...watch.missed, ...watch.priceChanges].map((x) => x.subscriptionId)).size
  const watchLine = watch.missed.length > 0 && watch.priceChanges.length > 0 ? 'A payment is missing and a price changed' : watch.missed.length > 0 ? 'A payment has not appeared' : 'A price changed'
  return (
    <>
      <div className="scroll navpad">
        <Header title={formatMonth(month)} backButton={false} right={<button className="round" onClick={() => go('settings')} aria-label="Settings"><Icon name="gear" /></button>} />
        <div className="hero">
          <div className="lbl">Left this month</div>
          <div className={`big ${left < 0 ? 'out' : ''}`}>{left < 0 ? '−' : ''}{formatInr(Math.abs(left))}</div>
          <div className="ribbon" role="img" aria-label="Income split into spent, unlogged and left">
            {spent > 0 && <i className="s" style={{ flex: spent / base }} />}
            {unlogged > 0 && <i className="u" style={{ flex: unlogged / base }} />}
            {left > 0 && <i className="l" style={{ flex: left / base }} />}
          </div>
          <div className="legend"><div><b>{formatInr(income)}</b>Income</div><div><b>{formatInr(spent)}</b>Spent</div><div><b>{formatInr(unlogged)}</b>Unlogged</div></div>
        </div>
        {upgrade && (
          <div className="card" role="status">
            <b>Kaasu updated your data</b>
            <p className="sub">This version changed how it stores data ({upgrade.from} to {upgrade.to}), and updated {upgradedCount} {upgradedCount === 1 ? 'record' : 'records'}. A copy from before is kept in Settings, under Saved copies.</p>
            {duplicates > 0 && <button className="alert off" onClick={() => go('people')}><span className="m"><b>{duplicates} possible {duplicates === 1 ? 'duplicate' : 'duplicates'} to review</b><span>Names that may be the same person, in People</span></span><Icon name="next" /></button>}
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn alt" style={{ margin: 0 }} onClick={() => go('settings')}>See saved copies</button>
              <button className="btn alt" style={{ margin: 0 }} onClick={() => update((s) => ({ ...s, settings: { ...s.settings, lastUpgrade: null } }))}>Got it</button>
            </div>
          </div>
        )}
        <div className="card"><b>Cash balance: {cash < 0 ? '−' : ''}{formatInr(Math.abs(cash))}</b><p className="sub">{cash > 0 && lastCash && lastCash <= addDays(today, -30) ? 'What did this cash buy? Add spending or an adjustment.' : 'Add cash spending or an adjustment with Add entry.'}</p><button className="btn alt" onClick={() => go('add')}>Add entry</button></div>
        <button className="alert off" onClick={() => go('bills')}><span className="m"><b>{state.bills.some((b) => b.status === 'pending-confirm') ? 'Confirm a bill sender' : 'Bills'}</b><span>Review due dates and payment reminders</span></span><Icon name="next" /></button>
        {attention > 0 && (
          <button className="alert" onClick={() => tab('subs')}><span className="m"><b>{attention === 1 ? '1 subscription needs a look' : `${attention} subscriptions need a look`}</b><span>{watchLine}</span></span><Icon name="next" /></button>
        )}
        {status === 'off' && (
          <button className="alert off" onClick={() => go('settings')}><span className="m"><b>SMS tracking is off</b><span>Forgotten payments will be missed</span></span><Icon name="next" /></button>
        )}
        {status === 'setup' && (
          <button className="alert off" onClick={() => go('smsSetup')}><span className="m"><b>Choose what Kaasu reads</b><span>Nothing is being read until you do. Your data is all here.</span></span><Icon name="next" /></button>
        )}
        {status === 'paused' && (
          <button className="alert off" onClick={() => go('settings')}><span className="m"><b>SMS reading is paused</b><span>Payments are not being caught</span></span><Icon name="next" /></button>
        )}
        {newSenders > 0 && (
          <button className="alert off" onClick={() => go('smsSetup')}><span className="m"><b>{newSenders} new sender{newSenders > 1 ? 's' : ''}</b><span>Not read unless you say so</span></span><Icon name="next" /></button>
        )}
        {status === 'on' && state.settings.sendersCutOff && (
          <button className="alert off" onClick={() => go('smsSetup')}><span className="m"><b>Some senders can't be listed</b><span>A new bank may be hidden. Search for it by name.</span></span><Icon name="next" /></button>
        )}
        {pending.length > 0 && (
          <button className="alert" onClick={() => go(pending.length > LONG_QUEUE ? 'triage' : 'review')}>
            <span className="m"><b>{pending.length} payment{pending.length > 1 ? 's' : ''} to explain</b><span>{[out ? `${formatInr(out)} went out` : '', cameIn ? `${formatInr(cameIn)} came in` : ''].filter(Boolean).join(', ')}</span></span>
            <Icon name="next" />
          </button>
        )}
        {due.length > 0 && <><Section title="Ask about money" action="All debts" onAction={() => tab('debts')} /><div className="panel">{due.map((d) => <DebtRow key={d.id} debt={d} />)}</div></>}
        {soon.length > 0 && <><Section title="Subscriptions soon" action="All" onAction={() => tab('subs')} /><div className="panel">{soon.map((x) => <SubRow key={x.id} sub={x} />)}</div></>}
        <Section title="Recent" action="All activity" onAction={() => tab('activity')} />
        {recent.length > 0 ? <div className="panel">{recent.map((t) => <TxnRow key={t.id} txn={t} />)}</div> : <p className="empty">No entries yet. Add one with the + button.</p>}
      </div>
      <Fab /><Tabs />
    </>
  )
}

const Section = ({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) => (
  <div className="sec"><h3>{title}</h3>{action && <button onClick={onAction}>{action}</button>}</div>
)

type Purpose = 'expense' | 'income' | 'subscription' | 'lent' | 'repaid' | 'cash' | 'shared' | 'settlement'

export function ReviewScreen() {
  const { state } = useStore()
  const [index, setIndex] = useState(0)
  const pending = pendingMessages(state)
  const message = pending[Math.min(index, pending.length - 1)]
  if (!message) return <ReviewDone />
  return <ReviewCard key={message.id} message={message} position={Math.min(index, pending.length - 1)} total={pending.length} onLater={() => setIndex((i) => i + 1)} />
}

function ReviewDone() {
  const { tab } = useStore()
  return (
    <div className="scroll">
      <Header title="All explained" backButton={false} />
      <p className="sub">Every payment has an answer.</p>
      <button className="btn" onClick={() => tab('home')}>Back to Home</button>
    </div>
  )
}

function ReviewCard({ message: m, position, total, onLater }: { message: Message; position: number; total: number; onLater: () => void }) {
  const { state, update, go, tab, toast } = useStore()
  const suggestion = suggestDecision(state, m)
  const settlementSuggestion = m.type === 'in' ? settlementFromSms(state, prettyPayee(m.payee), m.amount) : null
  const isOut = m.type === 'out'
  const name = prettyPayee(m.payee)
  const debts = openDebts(state)
  const [purpose, setPurpose] = useState<Purpose>(suggestion.kind)
  const [categoryId, setCategoryId] = useState<string | null>('categoryId' in suggestion ? suggestion.categoryId : null)
  const [remember, setRemember] = useState(false)
  const [note, setNote] = useState('')
  const [refundPurchaseId, setRefundPurchaseId] = useState<string | null>(null)
  const [billId, setBillId] = useState<string | null>(null)
  const date = localDate(new Date(m.receivedAt))
  const defaultEvent = activeEvents(state, date)[0] ?? state.events.find((e) => !e.archivedAt)
  const [shareEventId, setShareEventId] = useState(defaultEvent?.id ?? '')
  const [shareMethod, setShareMethod] = useState<'equal' | 'exact' | 'shares'>('equal')
  const [sharePeople, setSharePeople] = useState<string[]>(defaultEvent ? ['me', ...defaultEvent.memberIds] : [])
  const [shareAmounts, setShareAmounts] = useState<Record<string, string>>({})
  const [shareWeights, setShareWeights] = useState<Record<string, string>>({})
  const [debtId, setDebtId] = useState<string | null>('debtId' in suggestion ? suggestion.debtId : null)
  const [person, setPerson] = useState<Picked>({ personId: null, name: '' })
  const [askOn, setAskOn] = useState(addDays(localDate(), 14))
  const subscription = state.subs.find((x) => 'subscriptionId' in suggestion && x.id === suggestion.subscriptionId)
  const picked = state.debts.find((d) => d.id === debtId)
  const small = pendingMessages(state).filter((x) => x.type === 'out' && x.amount <= SMALL_PAYMENT && suggestDecision(state, x).kind !== 'cash').length
  const refundSuggestions = purpose === 'income' && categoryId === 'refund' ? refundCandidates(state, { id: '', type: 'in', amount: m.amount, categoryId: 'refund', payee: name, note: '', date: localDate(new Date(m.receivedAt)), source: 'sms' }) : []
  const bills = billCandidates(state, m)

  const options: [Purpose, string][] = isOut
    ? [['expense', 'Expense'], ['shared', 'Share it'], ['cash', 'Move to cash'], ...(subscription ? ([['subscription', 'Subscription']] as [Purpose, string][]) : []), ['lent', 'Lent to friend']]
    : [['income', 'Income'], ...(settlementSuggestion ? ([['settlement', 'Event settlement']] as [Purpose, string][]) : []), ...(debts.length ? ([['repaid', 'Debt repaid']] as [Purpose, string][]) : [])]

  const decision = (): Decision | null => {
    if (purpose === 'cash') return { kind: 'cash', note }
    if (purpose === 'expense' || purpose === 'income') return categoryId ? { kind: purpose, categoryId, note, remember } : null
    if (purpose === 'subscription') return subscription ? { kind: 'subscription', subscriptionId: subscription.id, note } : null
    if (purpose === 'repaid') return debtId ? { kind: 'repaid', debtId, note } : null
    if (!askOn || (!debtId && !person.personId && !person.name.trim())) return null
    return { kind: 'lent', debtId, person: person.name, personId: person.personId, askOn, note }
  }
  const ready = decision()
  const shareEvent = state.events.find((e) => e.id === shareEventId && !e.archivedAt)
  const shareReady = !!shareEvent && sharePeople.length > 0 && (shareMethod !== 'exact' || sharePeople.every((id) => parseRupees(shareAmounts[id] ?? '') !== null)) &&
    (!sharePeople.includes('me') || !!categoryId)
  // The next card appears under the finger, so a double tap must not log it too.
  const shownAt = useRef(Date.now())
  const finish = (change: Parameters<typeof update>[0], text: string) => {
    if (Date.now() - shownAt.current < DOUBLE_TAP_MS) return
    if (update(change, text) && total === 1) tab('home')
  }

  return (
    <>
      <div className="scroll">
        <div className="top small">
          <button className="round" onClick={() => tab('home')} aria-label="Close"><Icon name="close" /></button>
          <h2>What was this for?</h2>
          <span className="sub tnum">{position + 1} of {total}</span>
        </div>
        <div className="ticks">{Array.from({ length: Math.min(total, 30) }, (_, n) => <i key={n} className={n <= position ? 'done' : ''} />)}</div>
        {small >= 2 && <button className="smallbatch" onClick={() => go('bulk')}><span style={{ flex: 1 }}><b>{small} small payments up to {formatInr(SMALL_PAYMENT)}?</b> Log them together</span><Icon name="next" size={18} /></button>}
        <div className="sms"><small>{m.from}, {messageTime(m)}</small>{m.body}</div>
        <div className={`bigamt ${isOut ? 'out' : 'in'}`}>{isOut ? '−' : '+'}{formatInr(m.amount)}</div>
        <div className="sub">{isOut ? 'to' : 'from'} <b>{name}</b>{m.account ? `, account ${m.account}` : ''}</div>
        {bills.length > 0 && <><label className="f">Mark a matching bill paid when logging?</label><div className="chips">{bills.map((b) => <button key={b.id} className={`chip ${billId === b.id ? 'on' : ''}`} onClick={() => setBillId(billId === b.id ? null : b.id)}>{b.sender}, {b.dueDate ? formatDate(b.dueDate) : 'no date'}, {formatInr(b.amount)}</button>)}</div></>}
        <label className="f">This was</label>
        <Segment value={purpose} options={options} onChange={setPurpose} />
        {purpose === 'cash' && <div className="hint">This adds to cash and does not count as spending.</div>}
        {purpose === 'settlement' && settlementSuggestion && <div className="hint">Apply {formatInr(settlementSuggestion.amount)} from {state.people.find((p) => p.id === settlementSuggestion.personId)?.name ?? 'this member'} to {state.events.find((e) => e.id === settlementSuggestion.eventId)?.name ?? 'the event'}. It will not count as income.</div>}
        {purpose === 'shared' && <>
          <div className="hint">Choose the event and who shares this payment. Only your part counts as your spending.</div>
          <label className="f" htmlFor="share-event">Event</label>
          <select className="i" id="share-event" value={shareEventId} onChange={(e) => { const id = e.target.value; setShareEventId(id); const event = state.events.find((x) => x.id === id); setSharePeople(event ? ['me', ...event.memberIds] : []) }}>
            <option value="">Choose an event</option>{state.events.filter((e) => !e.archivedAt).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
          {shareEvent && <>
            <label className="f">Who shares the bill?</label>
            <div className="panel">{['me', ...shareEvent.memberIds].map((id) => {
              const personName = id === 'me' ? 'You' : state.people.find((p) => p.id === id)?.name ?? 'Someone'
              const checked = sharePeople.includes(id)
              return <div className="row" key={id}><label className="m"><input type="checkbox" checked={checked} onChange={() => setSharePeople((prev) => checked ? prev.filter((x) => x !== id) : [...prev, id])} /> {personName}</label>
                {checked && shareMethod === 'exact' && <input className="i" aria-label={`${personName} amount in rupees`} inputMode="decimal" value={shareAmounts[id] ?? ''} onChange={(e) => setShareAmounts((x) => ({ ...x, [id]: e.target.value }))} />}
                {checked && shareMethod === 'shares' && <input className="i" aria-label={`${personName} shares`} inputMode="numeric" value={shareWeights[id] ?? '1'} onChange={(e) => setShareWeights((x) => ({ ...x, [id]: e.target.value }))} />}
              </div>
            })}</div>
            <label className="f">Split</label><Segment value={shareMethod} options={[[ 'equal', 'Equal'], ['exact', 'Exact ₹'], ['shares', 'By shares']]} onChange={setShareMethod} />
            {sharePeople.includes('me') && <><label className="f">Your spending category</label><CategoryGrid kind="out" value={categoryId} onChange={setCategoryId} /></>}
          </>}
        </>}
        {(purpose === 'expense' || purpose === 'income') && (
          <>
            <label className="f">Category{'fromRule' in suggestion && suggestion.fromRule ? ', from your saved rule' : ''}</label>
            <CategoryGrid kind={m.type as Direction} value={categoryId} onChange={setCategoryId} />
            <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Always use this for {name}</label>
            {purpose === 'income' && categoryId === 'refund' && <><label className="f">Original purchase, if known</label><p className="sub">Choose one to link it. You can leave it unlinked and decide later.</p><div className="chips">{refundSuggestions.map((t) => <button key={t.id} className={`chip ${refundPurchaseId === t.id ? 'on' : ''}`} onClick={() => setRefundPurchaseId(refundPurchaseId === t.id ? null : t.id)}>{t.payee}, {formatDate(t.date)}, {formatInr(t.amount)}</button>)}</div></>}
          </>
        )}
        {purpose === 'subscription' && subscription && (
          <div className="hint">Matches <b>{subscription.name}</b>. Next charge moves to {formatDate(addCycle(subscription.next, subscription.cycle, subscription.anchorDay))}.{subscription.amount !== m.amount ? ` Price changes from ${formatInr(subscription.amount)} to ${formatInr(m.amount)}.` : ''}</div>
        )}
        {purpose === 'repaid' && (
          <>
            <label className="f">Who paid back?</label>
            <div className="chips">{debts.map((d) => <button key={d.id} className={`chip ${debtId === d.id ? 'on' : ''}`} onClick={() => setDebtId(d.id)}>{d.person}, {formatInr(debtLeft(d))}</button>)}</div>
            {picked && <div className="hint">{m.amount > debtLeft(picked) ? `${picked.person} owes ${formatInr(debtLeft(picked))}. The extra ${formatInr(m.amount - debtLeft(picked))} will count as income.` : `${picked.person} will owe ${formatInr(debtLeft(picked) - m.amount)} after this.`}</div>}
          </>
        )}
        {purpose === 'lent' && (
          <>
            <label className="f">Lent to</label>
            <div className="chips">
              <button className={`chip ${debtId === null ? 'on' : ''}`} onClick={() => setDebtId(null)}>New person</button>
              {debts.map((d) => <button key={d.id} className={`chip ${debtId === d.id ? 'on' : ''}`} onClick={() => setDebtId(d.id)}>{d.person}</button>)}
            </div>
            {debtId === null && <><label className="f" htmlFor="person">Name</label><PersonPicker value={person} onChange={setPerson} placeholder={name} /></>}
            <label className="f" htmlFor="askOn">Remind me to ask on</label>
            <input className="i" id="askOn" type="date" value={askOn} onChange={(e) => setAskOn(e.target.value)} />
          </>
        )}
        <label className="f" htmlFor="note">Note, if you want one</label>
        <input className="i" id="note" value={note} placeholder="Tea with team" onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="dock">
        <button className="btn" disabled={purpose === 'shared' ? !shareReady : purpose === 'settlement' ? !settlementSuggestion : !ready} onClick={() => {
          if (purpose === 'settlement' && settlementSuggestion) {
            finish((s) => addSettlement(s, { groupId: settlementSuggestion.groupId, eventId: settlementSuggestion.eventId, from: settlementSuggestion.personId, to: 'me', amount: settlementSuggestion.amount, date, note, messageId: m.id }), `${formatInr(settlementSuggestion.amount)} settlement recorded`)
            return
          }
          if (purpose === 'shared' && shareReady && shareEvent) {
            finish((s) => addSharedExpense(s, {
              eventId: shareEvent.id, paidBy: 'me', total: m.amount, date, payee: name, note, method: shareMethod,
              categoryId: categoryId ?? 'food', messageId: m.id,
              participants: sharePeople.map((who) => ({ who, ...(shareMethod === 'exact' ? { amount: parseRupees(shareAmounts[who] ?? '') ?? -1 } : {}), ...(shareMethod === 'shares' ? { weight: Number(shareWeights[who] ?? '1') } : {}) })),
            }).state, `${formatInr(m.amount)} shared`)
            return
          }
          if (ready) finish((s) => {
          const logged = logMessage(s, m.id, ready)
          const refund = logged.txns.find((t) => t.messageId === m.id)
          const linked = ready.kind === 'income' && ready.categoryId === 'refund' && refundPurchaseId && refund ? linkRefund(logged, refund.id, refundPurchaseId) : logged
          return billId && billCandidates(linked, m).some((b) => b.id === billId) ? setBillStatus(linked, billId, 'paid', Date.now()) : linked
        }, `${formatInr(m.amount)} logged`)
        }}>Log {formatInr(m.amount)}</button>
        <div className="acts">
          <button onClick={() => { if (position + 1 >= total) { tab('home'); toast('Still waiting. They stay on Home.') } else onLater() }}>Ask me later</button>
          <button onClick={() => finish((s) => ignoreMessage(s, m.id), 'Ignored')}>Not a real spend</button>
        </div>
      </div>
    </>
  )
}

/** The bulk screen's route id for every outgoing payment, rather than only the small ones. */
export const ALL_PAYMENTS = 'all'

export function BulkScreen() {
  const { state, route, update, back, tab } = useStore()
  const everything = route.id === ALL_PAYMENTS
  const candidates = pendingMessages(state).filter((m) => m.type === 'out' && suggestDecision(state, m).kind !== 'cash' && (everything || m.amount <= SMALL_PAYMENT))
  const [off, setOff] = useState<Set<string>>(new Set())
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const chosen = candidates.filter((m) => !off.has(m.id))
  const total = chosen.reduce((a, m) => a + m.amount, 0)
  const toggle = (id: string) => setOff((prev) => {
    const next = new Set(prev)
    if (!next.delete(id)) next.add(id)
    return next
  })
  const log = () => {
    if (!categoryId) return
    const ok = update((s) => logBatch(s, chosen.map((m) => m.id), categoryId, note), `${chosen.length} payments, ${formatInr(total)} logged`)
    if (!ok) return
    if (pendingMessages(state).length === chosen.length) tab('home')
    else back()
  }
  return (
    <>
      <div className="scroll">
        <Header title={everything ? 'All money out' : 'Small payments'} />
        <p className="sub">Give them one category. Untick anything that was different.</p>
        <div className="panel">
          {candidates.map((m) => (
            <label key={m.id} className="row">
              <input type="checkbox" checked={!off.has(m.id)} onChange={() => toggle(m.id)} />
              <span className="m"><div className="t">{prettyPayee(m.payee)}</div><div className="s">{messageTime(m)}</div></span>
              <span className="a out">−{formatInr(m.amount)}</span>
            </label>
          ))}
        </div>
        <label className="f">Category</label>
        <CategoryGrid kind="out" value={categoryId} onChange={setCategoryId} />
        <label className="f" htmlFor="bnote">Note, if you want one</label>
        <input className="i" id="bnote" value={note} placeholder="Small daily spends" onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="dock"><button className="btn" disabled={chosen.length === 0 || !categoryId} onClick={log}>Log {chosen.length} for {formatInr(total)}</button></div>
    </>
  )
}

type Filter = 'all' | 'out' | 'in' | 'sms'
const VISIBLE_STEP = 200

export function ActivityScreen() {
  const { state } = useStore()
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [visible, setVisible] = useState(VISIBLE_STEP)
  const q = query.toLowerCase()
  const matches = stateTxnsByDate(state).filter((t) =>
    (filter === 'all' || (filter === 'sms' ? t.source === 'sms' : t.type === filter)) &&
    (!q || `${t.payee} ${t.note} ${categoryOf(state, t.categoryId).name}`.toLowerCase().includes(q)))
  const shown = matches.slice(0, visible)
  const days = [...new Set(shown.map((t) => t.date))]
  const filters: [Filter, string][] = [['all', 'All'], ['out', 'Money out'], ['in', 'Money in'], ['sms', 'From SMS']]
  return (
    <>
      <div className="scroll navpad">
        <Header title="Activity" backButton={false} />
        <input className="i" aria-label="Search" placeholder="Search payee, category or note" value={query} style={{ marginBottom: 10 }} onChange={(e) => setQuery(e.target.value)} />
        <div className="chips">{filters.map(([v, label]) => <button key={v} className={`chip ${filter === v ? 'on' : ''}`} onClick={() => setFilter(v)}>{label}</button>)}</div>
        {days.length === 0 && <p className="empty">{state.txns.length ? 'No entries match. Try another word or filter.' : 'No entries yet. Add one with the + button.'}</p>}
        {days.map((d) => <div key={d}><div className="day">{formatDate(d)}</div><div className="panel">{shown.filter((t) => t.date === d).map((t) => <TxnRow key={t.id} txn={t} />)}</div></div>)}
        {matches.length > visible && <button className="btn alt" onClick={() => setVisible((v) => v + VISIBLE_STEP)}>Show more</button>}
      </div>
      <Fab /><Tabs />
    </>
  )
}

export function QuickAddScreen() {
  const { state, update, tab, go } = useStore()
  const [text, setText] = useState('')
  const [result, setResult] = useState<QuickAddResult | null>(null)
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const preview = () => {
    const next = parseQuickAdd(state, text)
    setResult(next)
    setCategoryId(next.ok ? next.categoryId : null)
  }
  const save = () => {
    if (!result?.ok || !categoryId) return
    if (update((s) => addManualTxn(s, { ...result.draft, categoryId, note: '' }), 'Entry saved')) tab('home')
  }
  return (
    <>
      <div className="scroll">
        <Header title="Quick add" />
        <p className="sub">Type it as you would say it. A leading + means money in.</p>
        <label className="f" htmlFor="quick">Entry</label>
        <input
          className="i big tnum" id="quick" value={text} placeholder="tea 20" maxLength={MAX_QUICK_ADD}
          autoComplete="off" autoFocus onChange={(e) => { setText(e.target.value); setResult(null) }}
        />
        <div className="chips">
          {['tea 20', 'uber 350 yesterday', '+5000 salary'].map((example) => (
            <button key={example} className="chip" onClick={() => { setText(example); setResult(null) }}>{example}</button>
          ))}
        </div>
        {!result && <div className="hint">Add a date with today, yesterday or 2026-11-01. Nothing is saved until you preview and choose a category.</div>}
        {result && !result.ok && <div className="hint" role="alert">{result.reason}</div>}
        {result?.ok && (
          <>
            <div className="card">
              <div className={`bigamt ${result.draft.type}`} style={{ marginTop: 0 }}>{result.draft.type === 'out' ? '−' : '+'}{formatInr(result.draft.amount)}</div>
              <p className="sub" style={{ margin: 0 }}>{result.draft.type === 'out' ? 'to' : 'from'} <b>{result.draft.payee}</b>, {formatDate(result.draft.date)}</p>
            </div>
            <label className="f">Category{result.fromRule ? ', from your saved rule' : ''}</label>
            <CategoryGrid kind={result.draft.type} value={categoryId} onChange={setCategoryId} />
            {!categoryId && <div className="hint" role="alert">Choose a category before saving.</div>}
          </>
        )}
        <button className="btn alt" style={{ marginTop: 8 }} onClick={() => go('add')}>Use the full form instead</button>
      </div>
      {result?.ok ? (
        <div className="dock"><button className="btn" disabled={!categoryId} onClick={save}>Save {formatInr(result.draft.amount)}</button></div>
      ) : (
        <div className="dock"><button className="btn" onClick={preview}>Preview</button></div>
      )}
    </>
  )
}

export function AddScreen() {
  const { state, update, back, toast, go } = useStore()
  const [type, setType] = useState<Direction>('out')
  const [cashMode, setCashMode] = useState<'none' | 'spend' | 'adjustment-in' | 'adjustment-out'>('none')
  const [confirmNegative, setConfirmNegative] = useState(false)
  const [amount, setAmount] = useState('')
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [payee, setPayee] = useState('')
  const [date, setDate] = useState(localDate())
  const [note, setNote] = useState('')
  const save = () => {
    const paise = parseRupees(amount)
    if (paise === null) return toast('Enter a valid amount')
    if ((cashMode === 'none' || cashMode === 'spend') && !categoryId) return toast('Choose a category')
    if (!date) return toast('Choose a date')
    if ((cashMode === 'spend' || cashMode === 'adjustment-out') && paise > cashBalance(state) && !confirmNegative) return setConfirmNegative(true)
    if (update((s) => cashMode === 'none'
      ? addManualTxn(s, { type, amount: paise, categoryId: categoryId!, payee: payee.trim() || 'Manual entry', note, date })
      : addCashTxn(s, { kind: cashMode, amount: paise, categoryId: cashMode === 'spend' ? categoryId! : 'cash-adjustment', payee: cashMode === 'spend' ? payee.trim() || 'Cash spending' : 'Cash adjustment', note, date }), 'Entry saved')) back()
  }
  return (
    <>
      <div className="scroll">
        <Header title="Add entry" />
        <button className="btn alt" onClick={() => go('quickAdd')}>Quick add: type "tea 20"</button>
        <label className="f">Cash</label>
        <Segment value={cashMode} options={[[ 'none', 'Other'], ['spend', 'Cash spending'], ['adjustment-in', 'Cash found'], ['adjustment-out', 'Cash forgotten']]} onChange={(value) => { setCashMode(value); setCategoryId(null); setConfirmNegative(false) }} />
        {cashMode === 'none' && <Segment value={type} options={[['out', 'Money out'], ['in', 'Money in']]} onChange={(t) => { setType(t); setCategoryId(null) }} />}
        <label className="f" htmlFor="amt">Amount</label>
        <input className="i big tnum" id="amt" inputMode="decimal" value={amount} placeholder="₹0" onChange={(e) => { setAmount(e.target.value); setConfirmNegative(false) }} />
        {(cashMode === 'none' || cashMode === 'spend') && <><label className="f">Category</label><CategoryGrid kind={cashMode === 'spend' ? 'out' : type} value={categoryId} onChange={setCategoryId} /></>}
        {(cashMode === 'none' || cashMode === 'spend') && <><label className="f" htmlFor="payee">{cashMode === 'spend' || type === 'out' ? 'Paid to' : 'Received from'}</label><input className="i" id="payee" value={payee} onChange={(e) => setPayee(e.target.value)} /></>}
        <label className="f" htmlFor="date">Date</label>
        <input className="i" id="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <label className="f" htmlFor="anote">Note</label>
        <input className="i" id="anote" value={note} onChange={(e) => setNote(e.target.value)} />
        {confirmNegative && <div className="hint" role="alert">This would make your cash balance negative. Save again to confirm.</div>}
      </div>
      <div className="dock"><button className="btn" onClick={save}>Save entry</button></div>
    </>
  )
}

export function TxnScreen() {
  const { state, route, update, back, go } = useStore()
  const txn = state.txns.find((t) => t.id === route.id)
  const [note, setNote] = useState(txn?.note ?? '')
  const [confirmDelete, setConfirmDelete] = useState(false)
  if (!txn) return <Missing />
  const message = state.messages.find((m) => m.id === txn.messageId)
  const fixed = txn.categoryId === 'lent' || txn.categoryId === 'repay'
  const purchase = state.txns.find((t) => t.id === txn.refundOf)
  const candidates = txn.type === 'in' && txn.categoryId === 'refund' && !purchase ? refundCandidates(state, txn) : []
  return (
    <div className="scroll">
      <Header title="Entry" />
      <div className={`bigamt ${txn.type}`} style={{ marginTop: 0 }}>{txn.type === 'out' ? '−' : '+'}{formatInr(txn.amount)}</div>
      <p className="sub">{txn.payee.trim().toLowerCase() === 'unknown payee' || !txn.payee.trim() ? txn.payee : <button onClick={() => go('payee', txn.id)}>{txn.payee}</button>}, {formatDate(txn.date)}</p>
      {message && <div className="sms"><small>Original message</small>{message.body}</div>}
      {txn.cashKind && txn.cashKind !== 'spend' ? <div className="hint">{txn.cashKind === 'withdrawal' ? 'Move to cash, not spending.' : 'Cash adjustment.'}</div> : fixed ? <div className="hint">Linked to a debt, so it does not count as income or spending.</div> : purchase ? <div className="hint">Refund for {purchase.payee} on {formatDate(purchase.date)}. It reduces spending in the purchase month.</div> : (
        <><label className="f">Category</label><CategoryGrid kind={txn.type} value={txn.categoryId} onChange={(categoryId) => update((s) => updateTxn(s, txn.id, { categoryId }))} /></>
      )}
      {txn.type === 'in' && txn.categoryId === 'refund' && !purchase && <><label className="f">Link to a purchase</label><p className="sub">Choose the original purchase. Until linked, this remains income.</p>{candidates.length ? <div className="chips">{candidates.map((t) => <button key={t.id} className="chip" onClick={() => update((s) => linkRefund(s, txn.id, t.id), 'Refund linked')}>{t.payee}, {formatDate(t.date)}, {formatInr(t.amount)}</button>)}</div> : <p className="sub">No eligible purchases yet. You can link this later.</p>}</>}
      <label className="f" htmlFor="tnote">Note</label>
      <input className="i" id="tnote" value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="btn" onClick={() => { if (update((s) => updateTxn(s, txn.id, { note }), 'Changes saved')) back() }}>Save changes</button>
      {confirmDelete && <div className="hint" role="alert">Deleting this would make your cash balance negative. Delete again to confirm.</div>}
      <button className="btn alt" style={{ marginTop: 8 }} onClick={() => {
        if ((txn.cashKind === 'withdrawal' || txn.cashKind === 'adjustment-in') && cashBalance(state) - txn.amount < 0 && !confirmDelete) return setConfirmDelete(true)
        if (update((s) => deleteTxn(s, txn.id), message ? 'Deleted. The message is back in review.' : 'Deleted')) back()
      }}>
        {message ? 'Delete and review message again' : 'Delete entry'}
      </button>
    </div>
  )
}

export function Missing() {
  const { tab } = useStore()
  return <div className="scroll"><Header title="Not found" backButton={false} /><p className="sub">This item no longer exists.</p><button className="btn" onClick={() => tab('home')}>Back to Home</button></div>
}
