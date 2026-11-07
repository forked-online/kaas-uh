import { useEffect, useState } from 'react'
import { formatDate, localDate } from '../domain/dates'
import {
  confirmIntake, deleteStoredMessages, ignoreBefore, knownNames, LONG_QUEUE, mergeListed, newlyApproved, previewIntake, previewStillHolds, pendingBefore, senderChoices, startPoint, storedBefore, storedBySender, type IntakePreview, type SenderChoice,
} from '../domain/intake'
import { pendingMessages, suggestDecision } from '../domain/ledger'
import { formatInr } from '../domain/money'
import { MAX_SENDERS, senderFilter } from '../domain/senders'
import type { InboxMessage, SenderCount } from '../domain/types'
import { SmsInbox } from '../native/smsInbox'
import { useStore } from '../store/AppStore'
import { readApproved } from '../store/smsScan'
import { ALL_PAYMENTS } from './moneyScreens'
import { BlockedSmsCard, Header } from './parts'

const errorText = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const dayStart = (date: string) => new Date(`${date}T00:00:00`).getTime()
const rupeeRange = (min: number, max: number) => (min === max ? formatInr(min) : `${formatInr(min)} to ${formatInr(max)}`)

type Step = 'start' | 'senders' | 'preview'

/**
 * Choose a start point, then senders, then see a dry run. Nothing is saved until the last button, and text is only read
 * for the preview, from the senders ticked here. With consent already given, it opens on the sender list instead.
 */
export function SmsSetupScreen() {
  const { state, update, tab, go, toast, back } = useStore()
  const hadStart = state.settings.smsStartMs
  const [step, setStep] = useState<Step>(hadStart === null ? 'start' : 'senders')
  const [mode, setMode] = useState<'now' | 'date'>('now')
  const [date, setDate] = useState(state.settings.lastScanMs > 0 ? localDate(new Date(state.settings.lastScanMs)) : localDate())
  const [startMs, setStartMs] = useState<number | null>(hadStart)
  const [blocked, setBlocked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [rows, setRows] = useState<SenderChoice[] | null>(null)
  const [listed, setListed] = useState<{ sinceMs: number; senders: SenderCount[] }>({ sinceMs: 0, senders: [] })
  const [cutOff, setCutOff] = useState(false)
  const [search, setSearch] = useState('')
  const [found, setFound] = useState<{ names: string[]; truncated: boolean } | null>(null)
  const [ticked, setTicked] = useState<Set<string>>(new Set(state.settings.approvedSenders))
  const [preview, setPreview] = useState<{ result: IntakePreview; inbox: InboxMessage[]; senders: string[] } | null>(null)

  // No history to read, so no text is touched at all. The next scan picks up anything that arrives before saving.
  const fromNow = hadStart === null && mode === 'now'

  const loadSenders = async (sinceMs: number) => {
    setBusy(true)
    try {
      if ((await SmsInbox.requestPermissions()).sms !== 'granted') return setBlocked(true)
      setBlocked(false)
      const { senders, truncated } = await SmsInbox.listSenders({ sinceMs, known: [...knownNames(state)] })
      setListed({ sinceMs, senders })
      setCutOff(truncated)
      setFound(null)
      setRows(senderChoices(state, senders))
      setStep('senders')
    } catch (cause) {
      toast(errorText(cause))
    } finally {
      setBusy(false)
    }
  }
  // Already set up: straight to the list, with counts since the start point.
  useEffect(() => {
    if (hadStart !== null) void loadSenders(hadStart)
    // Only on opening. Later changes to the state must not reset ticks made here.
  }, [])

  const chooseStart = () => {
    try {
      const ms = startPoint(fromNow ? null : date, Date.now())
      setStartMs(ms)
      // "From now on" has no history to count, so it lists every sender on the phone. Names and counts only.
      void loadSenders(fromNow ? 0 : ms)
    } catch (cause) {
      toast(errorText(cause))
    }
  }

  const findSender = async () => {
    const contains = senderFilter(search)
    if (!contains) return toast('Type part of the sender\'s name, in letters or digits')
    setBusy(true)
    try {
      const { senders, truncated } = await SmsInbox.listSenders({ sinceMs: listed.sinceMs, contains })
      const merged = mergeListed(listed.senders, senders)
      setListed({ sinceMs: listed.sinceMs, senders: merged })
      setRows(senderChoices(state, merged))
      setFound({ names: senders.map((x) => x.name), truncated })
    } catch (cause) {
      toast(errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  const answer = (start: number) => ({
    startMs: start,
    approved: [...ticked],
    declined: (rows ?? []).filter((r) => !ticked.has(r.name)).map((r) => r.name),
  })

  const finish = (start: number, inbox: InboxMessage[]) => {
    const now = Date.now()
    if (preview && !previewStillHolds(state, preview.result, inbox, now)) {
      setPreview({ ...preview, result: previewIntake(state, inbox, now) })
      return toast('A check just found some of these. Here is the updated count.')
    }
    if (!update((s) => confirmIntake(s, answer(start), inbox, Date.now()), 'Saved')) return
    const added = preview?.result.added ?? 0
    if (hadStart !== null && added === 0) return back()
    tab('home')
    if (added > 0) go(added + pendingMessages(state).length > LONG_QUEUE ? 'triage' : 'review')
  }

  const toPreview = async () => {
    if (startMs === null) return
    const senders = newlyApproved(state, [...ticked])
    if (hadStart !== null && senders.length === 0) return finish(startMs, [])
    setBusy(true)
    try {
      const now = Date.now()
      const inbox = fromNow ? [] : await readApproved(SmsInbox, startMs, senders)
      setPreview({ result: previewIntake(state, inbox, now), inbox, senders })
      setStep('preview')
    } catch (cause) {
      toast(errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  const toggle = (name: string) => setTicked((prev) => {
    const next = new Set(prev)
    if (!next.delete(name)) next.add(name)
    return next
  })

  if (step === 'start') {
    return (
      <div className="scroll">
        <Header title="Where should Kaasu start?" />
        <p className="sub">Nothing has been read. Earlier messages are left alone.</p>
        <div className="panel">
          <label className="row"><input type="radio" name="start" checked={mode === 'now'} onChange={() => setMode('now')} /><span className="m"><div className="t">From now on</div><div className="s">Only messages that arrive after this</div></span></label>
          <label className="row"><input type="radio" name="start" checked={mode === 'date'} onChange={() => setMode('date')} /><span className="m"><div className="t">From a date</div><div className="s">You'll see what that adds before anything is saved</div></span></label>
        </div>
        {mode === 'date' && (
          <>
            <label className="f" htmlFor="startDate">Start date</label>
            <input className="i" id="startDate" type="date" max={localDate()} value={date} onChange={(e) => setDate(e.target.value)} />
            {state.settings.lastScanMs > 0 && <p className="sub">Kaasu last checked on {formatDate(localDate(new Date(state.settings.lastScanMs)))}. Starting from then misses nothing since.</p>}
          </>
        )}
        {blocked && <BlockedSmsCard retry="tap Next again" />}
        <button className="btn" disabled={busy || (mode === 'date' && !date)} onClick={chooseStart}>Next</button>
        <button className="btn alt" style={{ marginTop: 8 }} onClick={back}>Not now</button>
      </div>
    )
  }

  if (step === 'preview' && preview && startMs !== null) {
    const { result, inbox, senders } = preview
    const quiet = senders.filter((name) => !result.senders.some((x) => x.sender === name))
    return (
      <>
        <div className="scroll">
          <Header title="Before anything is saved" />
          {fromNow && <p className="sub">From now on means nothing to add yet. No message text was read.</p>}
          {result.read > 0 && <p className="sub">Read {plural(result.read, 'message')} from these senders. Payments and bills can be kept; {plural(result.bills ?? 0, 'bill')} would be saved or updated, and {plural(result.skipped, 'other message')} would be dropped.</p>}
          <div className="panel">
            {result.senders.map((x) => (
              <div key={x.sender} className="row"><span className="m"><div className="t">{x.sender}</div><div className="s">{plural(x.payments, 'payment')}</div></span><span className="sub tnum">{rupeeRange(x.minPaise, x.maxPaise)}</span></div>
            ))}
            {quiet.map((name) => <div key={name} className="row"><span className="m"><div className="t">{name}</div><div className="s">No new payments</div></span></div>)}
          </div>
          {result.added > LONG_QUEUE && <div className="hint">That's a long list. You can clear older ones or log many together next.</div>}
        </div>
        <div className="dock">
          <button className="btn" onClick={() => finish(startMs, inbox)}>{result.added > 0 ? `Add ${plural(result.added, 'payment')}` : 'Save my choices'}</button>
          <div className="acts"><button onClick={() => { setPreview(null); setStep('senders') }}>Change senders</button></div>
        </div>
      </>
    )
  }

  const shown = rows ?? []
  const foundNames = new Set(found?.names)
  const rest = shown.filter((r) => !foundNames.has(r.name))
  const suggested = rest.filter((r) => r.likely && !r.isNew && !r.approved)
  const fresh = rest.filter((r) => r.isNew)
  const mine = rest.filter((r) => r.approved)
  const others = rest.filter((r) => !r.likely && !r.isNew && !r.approved)
  const group = (title: string, list: SenderChoice[]) => list.length > 0 && (
    <>
      <div className="sec"><h3>{title}</h3></div>
      <div className="panel">
        {list.map((r) => (
          <label key={r.name} className="row">
            <input type="checkbox" checked={ticked.has(r.name)} onChange={() => toggle(r.name)} />
            <span className="m"><div className="t">{r.name}</div><div className="s">{plural(r.count, 'message')}</div></span>
          </label>
        ))}
      </div>
    </>
  )
  return (
    <>
      <div className="scroll">
        <Header title="Who may Kaasu read?" />
        <p className="sub">{hadStart === null ? 'These are names and counts only. No message text has been read.' : 'Names and counts only. Text is read only from ticked senders.'} Tick a sender to let Kaasu read its messages. Android's permission can't do this, so this limit is Kaasu's own. Personal numbers are never offered.</p>
        {blocked && <BlockedSmsCard retry="come back to this screen" />}
        {rows === null && !blocked && <p className="empty">Looking at sender names</p>}
        {rows !== null && shown.length === 0 && <p className="empty">No senders found. Come back after your first bank message.</p>}
        {(cutOff || state.settings.sendersCutOff) && (
          <div className="hint" role="alert">
            <b>Some senders aren't listed.</b> There are too many to show, so only the {MAX_SENDERS} most recent new ones are here. A bank that rarely messages may be missing. Search for part of its name.
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <input className="i" aria-label="Search sender names" placeholder="HDFC" value={search} onChange={(e) => setSearch(e.target.value)} />
              <button className="btn mini" disabled={busy} onClick={() => void findSender()}>Search</button>
            </div>
            {found && found.names.length === 0 && <p style={{ margin: '8px 0 0' }}>No sender has that in its name.</p>}
            {found?.truncated && <p style={{ margin: '8px 0 0' }}>Still too many. Type more of the name.</p>}
          </div>
        )}
        {group('Found', shown.filter((r) => foundNames.has(r.name)))}
        {group('You chose', mine)}
        {group('New', fresh)}
        {group('Likely banks, tick the ones that are yours', suggested)}
        {group('Others', others)}
      </div>
      <div className="dock">
        <button className="btn" disabled={busy || ticked.size === 0} onClick={() => void toPreview()}>{ticked.size === 0 ? 'Tick at least one' : `Continue with ${plural(ticked.size, 'sender')}`}</button>
      </div>
    </>
  )
}

export function TriageScreen() {
  const { state, update, go, tab } = useStore()
  const pending = pendingMessages(state)
  const oldest = pending[0]
  const [date, setDate] = useState(localDate())
  if (!oldest) {
    return (
      <div className="scroll">
        <Header title="Nothing waiting" />
        <p className="sub">Every payment has an answer.</p>
        <button className="btn" onClick={() => tab('home')}>Back to Home</button>
      </div>
    )
  }
  const before = date ? pendingBefore(state, dayStart(date)) : []
  const out = pending.filter((m) => m.type === 'out' && suggestDecision(state, m).kind !== 'cash').length
  return (
    <div className="scroll">
      <Header title="Payments waiting" />
      <p className="sub">{plural(pending.length, 'payment')} to explain, going back to {formatDate(localDate(new Date(oldest.receivedAt)))}. You don't have to do them one by one.</p>
      <div className="card">
        <b>Ignore older ones</b>
        <label className="f" htmlFor="ignoreDate">Ignore everything before</label>
        <input className="i" id="ignoreDate" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <p className="sub">They stay stored, but won't be asked about or counted.</p>
        <button className="btn alt" style={{ margin: 0 }} disabled={before.length === 0} onClick={() => update((s) => ignoreBefore(s, dayStart(date)), `Ignored ${plural(before.length, 'payment')}`)}>Ignore {plural(before.length, 'payment')}</button>
      </div>
      {out > 0 && <button className="btn alt" onClick={() => go('bulk', ALL_PAYMENTS)}>Log {plural(out, 'money-out payment')} together</button>}
      <button className="btn alt" style={{ marginTop: 8 }} onClick={() => go('review')}>Go one by one</button>
      <button className="btn alt" style={{ marginTop: 8 }} onClick={() => tab('home')}>Later</button>
    </div>
  )
}

export function SmsStoredScreen() {
  const { state, update } = useStore()
  const [asking, setAsking] = useState<string | null>(null)
  const [date, setDate] = useState('')
  const groups = storedBySender(state)
  const old = date ? storedBefore(state, dayStart(date)) : []
  const remove = (key: string, count: number, change: Parameters<typeof update>[0]) => {
    if (asking !== key) return setAsking(key)
    update(change, `Deleted ${plural(count, 'message')}`)
    setAsking(null)
  }
  return (
    <div className="scroll">
      <Header title="Stored messages" />
      <p className="sub">Deleting keeps your entries, and removes the original text and any unanswered payment. Kaasu won't read those messages again. An entry whose message is gone can still be deleted, but can't go back to review.</p>
      {groups.length === 0 && <p className="empty">No messages stored.</p>}
      {groups.length > 0 && (
        <>
          <div className="sec"><h3>By sender</h3></div>
          <div className="panel">
            {groups.map((g) => (
              <div key={g.sender} className="row">
                <span className="m"><div className="t">{g.sender}</div><div className="s">{plural(g.count, 'message')}{g.waiting ? `, ${g.waiting} waiting for an answer` : ''}</div></span>
                <button className="btn mini alt" onClick={() => remove(g.sender, g.count, (s) => deleteStoredMessages(s, { sender: g.sender }))}>{asking === g.sender ? 'Really delete?' : 'Delete'}</button>
              </div>
            ))}
          </div>
          <p className="sub">This doesn't stop new messages from that sender. Untick it under Choose senders for that.</p>
          <div className="sec"><h3>By date</h3></div>
          <label className="f" htmlFor="deleteDate">Delete everything before</label>
          <input className="i" id="deleteDate" type="date" value={date} onChange={(e) => { setDate(e.target.value); setAsking(null) }} />
          <button className="btn alt" disabled={old.length === 0} onClick={() => remove('date', old.length, (s) => deleteStoredMessages(s, { beforeMs: dayStart(date) }))}>{asking === 'date' ? `Really delete ${plural(old.length, 'message')}?` : `Delete ${plural(old.length, 'message')}`}</button>
        </>
      )}
    </div>
  )
}
