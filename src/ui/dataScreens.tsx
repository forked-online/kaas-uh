import { useEffect, useRef, useState } from 'react'
import { applyMerge, applyReplace, createBackup, MAX_BACKUP_BYTES, mergePlan, openBackup, toCsv, type BackupData, type MergePlan } from '../domain/backup'
import { formatDate, localDate } from '../domain/dates'
import { pauseSms, resumeSms, smsStatus, stopSms } from '../domain/intake'
import { addCategory, forgetRule, setBudget } from '../domain/ledger'
import { isZeroText, parseRupees } from '../domain/money'
import { shareFile } from '../native/files'
import { askNotificationPermission } from '../native/reminders'
import { SmsInbox } from '../native/smsInbox'
import { useStore } from '../store/AppStore'
import { BlockedSmsCard, Header, Segment, Tile } from './parts'
import { SavedCopiesList } from './savedCopies'
import type { Direction } from '../domain/types'

const errorText = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))
const SHOWN_CHECKS = 10

export function SettingsScreen() {
  const { state, update, go, toast, scan, copies } = useStore()
  const [blocked, setBlocked] = useState(false)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<Direction>('out')
  const status = smsStatus(state)
  const { smsStartMs, approvedSenders, scanLog } = state.settings
  const enabled = status !== 'off'
  const [permission, setPermission] = useState<string | null>(null)
  useEffect(() => {
    if (!enabled) return
    let active = true
    SmsInbox.checkPermissions().then(({ sms }) => { if (active) setPermission(sms) }).catch((cause: unknown) => toast(errorText(cause)))
    return () => { active = false }
  }, [enabled, toast])
  const toggle = async () => {
    if (enabled) return void update(stopSms)
    try {
      if ((await SmsInbox.requestPermissions()).sms !== 'granted') return setBlocked(true)
      setBlocked(false)
      await askNotificationPermission()
      update((s) => ({ ...s, settings: { ...s.settings, smsEnabled: true } }))
      go('smsSetup')
    } catch (cause) {
      toast(errorText(cause))
    }
  }
  const statusText = {
    off: 'Off. Only manual entries are recorded, and nothing is read',
    setup: 'Waiting for you. Nothing is read until you choose a start point and senders',
    paused: 'Paused. Nothing is being read',
    on: `Reading ${approvedSenders.length} sender${approvedSenders.length === 1 ? '' : 's'}, from ${smsStartMs === null ? '' : formatDate(localDate(new Date(smsStartMs)))}`,
  }[status]
  const saveBudget = (id: string, text: string) => {
    if (isZeroText(text)) return void update((s) => setBudget(s, id, 0))
    const paise = parseRupees(text)
    if (paise !== null) update((s) => setBudget(s, id, paise))
  }
  return (
    <div className="scroll">
      <Header title="Settings" />
      <div className="panel">
        <div className="row">
          <span className="m"><div className="t">Read bank and UPI messages</div><div className="s">{statusText}</div></span>
          <input className="switch" type="checkbox" aria-label="Read bank and UPI messages" checked={enabled} onChange={() => void toggle()} />
        </div>
      </div>
      {blocked && <BlockedSmsCard retry="turn this on again" />}
      {enabled && permission !== null && permission !== 'granted' && <div className="hint" role="alert">Android's SMS permission is off, so nothing can be read. Choosing senders asks for it again.</div>}
      {status === 'setup' && <button className="btn" onClick={() => go('smsSetup')}>Choose start point and senders</button>}
      {status === 'on' && (
        <>
          <button className="btn alt" onClick={() => void scan().then(() => toast('Messages checked')).catch((cause: unknown) => toast(errorText(cause)))}>Check messages now</button>
          <button className="btn alt" style={{ marginTop: 8 }} onClick={() => go('smsSetup')}>Choose senders</button>
          <button className="btn alt" style={{ marginTop: 8 }} onClick={() => update(pauseSms, 'Paused')}>Pause reading</button>
        </>
      )}
      {status === 'paused' && (
        <>
          <button className="btn" onClick={() => update((s) => resumeSms(s, Date.now(), true), 'Resumed. Catching up on the next check.')}>Resume and catch up</button>
          <button className="btn alt" style={{ marginTop: 8 }} onClick={() => update((s) => resumeSms(s, Date.now(), false), 'Resumed from now')}>Resume from now, skipping the pause</button>
        </>
      )}
      <p className="sub">Pause is a short break: your choices stay, and you decide on resuming whether to catch up. The switch ends reading: next time you choose a start point and senders again.</p>
      {state.messages.length > 0 && <button className="btn alt" onClick={() => go('smsStored')}>Stored messages ({state.messages.length})</button>}
      <div className="card">
        <b>Android's permission</b>
        <p className="sub" style={{ margin: '6px 0 10px' }}>Android's SMS permission can't be limited to some senders. Kaasu limits itself, in its own code. To take the permission away completely, open App settings, then Permissions, then SMS, and choose Don't allow. Wording varies by phone.</p>
        <button className="btn alt" style={{ margin: 0 }} onClick={() => void SmsInbox.openAppSettings()}>Open App settings</button>
      </div>
      {scanLog.length > 0 && (
        <>
          <div className="sec"><h3>Recent checks</h3></div>
          <div className="panel">
            {[...scanLog].reverse().slice(0, SHOWN_CHECKS).map((e) => (
              <div key={e.at} className="row"><span className="m"><div className="t" style={{ fontWeight: 600 }}>Read {e.read}, kept {e.kept}, skipped {e.skipped}{e.read - e.kept - e.skipped > 0 ? `, already had ${e.read - e.kept - e.skipped}` : ''}</div><div className="s">{formatDate(localDate(new Date(e.at)))} at {new Date(e.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</div></span></div>
            ))}
          </div>
          <p className="sub">Counts only. Kaasu keeps no record of skipped text or of other senders.</p>
        </>
      )}

      <div className="sec"><h3>Remembered payees</h3></div>
      {Object.keys(state.rules).length ? (
        <div className="panel">
          {Object.entries(state.rules).map(([key, categoryId]) => (
            <div key={key} className="row">
              <Tile categoryId={categoryId} />
              <span className="m"><div className="t">{key}</div><div className="s">{state.categories.find((c) => c.id === categoryId)?.name ?? 'Uncategorised'}</div></span>
              <button className="sub" style={{ fontWeight: 700 }} onClick={() => update((s) => forgetRule(s, key))}>Forget</button>
            </div>
          ))}
        </div>
      ) : <p className="empty">None yet. Tick “Always use this” when you log a payment.</p>}

      <div className="sec"><h3>Monthly budgets</h3></div>
      <div className="panel">
        {state.categories.filter((c) => c.kind === 'out').map((c) => (
          <div key={c.id} className="row">
            <Tile categoryId={c.id} />
            <span className="m t">{c.name}</span>
            <input className="i tnum" aria-label={`${c.name} budget in rupees`} inputMode="decimal" placeholder="None" style={{ width: 96, padding: 8, textAlign: 'right', background: 'var(--rise2)' }} defaultValue={c.budget ? c.budget / 100 : ''} onChange={(e) => saveBudget(c.id, e.target.value)} />
          </div>
        ))}
      </div>

      <div className="sec"><h3>Add a category</h3></div>
      <Segment value={kind} options={[['out', 'Money out'], ['in', 'Money in']]} onChange={setKind} />
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <input className="i" aria-label="Category name" placeholder="Pets" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn mini" onClick={() => { if (update((s) => addCategory(s, name, kind), 'Category added')) setName('') }}>Add</button>
      </div>

      <div className="sec"><h3>Your data</h3></div>
      <div className="card">
        <p className="sub" style={{ margin: '0 0 10px' }}>Everything stays on this phone, so losing it loses your data unless you keep a backup elsewhere. {state.settings.lastBackupDate ? `Last backup ${formatDate(state.settings.lastBackupDate)}.` : 'No backup yet.'}</p>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn alt" style={{ margin: 0 }} onClick={() => go('export')}>Export</button>
          <button className="btn alt" style={{ margin: 0 }} onClick={() => go('import')}>Import</button>
        </div>
      </div>

      <div className="sec"><h3>Saved copies on this phone</h3></div>
      <p className="sub">Kept before an update changes your data and before Replace everything. Only the newest 3 stay. They are on this phone too, so they don't replace a backup.</p>
      <SavedCopiesList copies={copies} />
    </div>
  )
}

export function ExportScreen() {
  const { state, update, toast, back } = useStore()
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const today = localDate()
  const backup = async () => {
    if (password.length < 8) return toast('Use a password of at least 8 characters')
    if (password !== repeat) return toast('The two passwords do not match')
    setBusy(true)
    try {
      const file = await createBackup(state, password, today)
      if (await shareFile(`kaasu-backup-${today}.kaasu`, file, 'application/octet-stream')) {
        update((s) => ({ ...s, settings: { ...s.settings, lastBackupDate: today } }), 'Backup exported. Keep it somewhere other than this phone.')
        back()
      } else toast('Backup cancelled. Nothing was saved.')
    } catch (cause) {
      toast('Backup failed: ' + errorText(cause))
    } finally {
      setBusy(false)
    }
  }
  const csv = () => {
    shareFile(`kaasu-entries-${today}.csv`, toCsv(state), 'text/csv')
      .then((done) => toast(done ? 'Spreadsheet exported. It has no password.' : 'Export cancelled.'))
      .catch((cause: unknown) => toast('Export failed: ' + errorText(cause)))
  }
  return (
    <div className="scroll">
      <Header title="Export" />
      <div className="card">
        <b>Full backup</b>
        <p className="sub" style={{ margin: '6px 0 0' }}>Entries, messages, subscriptions, debts, saved payees and budgets, locked with a password. If you forget it, the backup can never be opened.</p>
        <label className="f" htmlFor="pw">Password</label>
        <input className="i" id="pw" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <label className="f" htmlFor="pw2">Repeat password</label>
        <input className="i" id="pw2" type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        <button className="btn" disabled={busy} onClick={() => void backup()}>{busy ? 'Creating backup' : 'Create backup'}</button>
      </div>
      <div className="card">
        <b>Spreadsheet</b>
        <p className="sub" style={{ margin: '6px 0 0' }}>All entries as CSV. It has no password and can't be imported back.</p>
        <button className="btn alt" onClick={csv}>Export CSV</button>
      </div>
    </div>
  )
}

export function ImportScreen() {
  const { state, update, tab, toast, copies } = useStore()
  const fileInput = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [opened, setOpened] = useState<{ created: string; data: BackupData; plan: MergePlan } | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [useBackup, setUseBackup] = useState<string[]>([])
  const [replacing, setReplacing] = useState(false)
  const replace = async (data: BackupData) => {
    setReplacing(true)
    try {
      await copies.keepBeforeReplace()
    } catch (cause) {
      setReplacing(false)
      return toast('Nothing was replaced, because a copy of this phone could not be kept: ' + errorText(cause))
    }
    if (update((s) => applyReplace(s, data), 'Replaced with the backup. A copy from before is in Settings.')) tab('home')
    else setReplacing(false)
  }

  const pick = async (file: File | undefined) => {
    if (!file) return
    setError('')
    if (file.size > MAX_BACKUP_BYTES) return setError('This file is larger than 50 MB, so it is not a Kaasu backup.')
    try {
      setText(await file.text())
      setFileName(file.name)
    } catch (cause) {
      setError('Could not read that file: ' + errorText(cause))
    }
  }
  const open = async () => {
    setBusy(true)
    setError('')
    try {
      const result = await openBackup(text, password)
      setOpened({ ...result, plan: mergePlan(state, result.data) })
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  if (opened) {
    const { plan, data, created } = opened
    const rows: [string, number, number][] = [
      ['Entries', data.txns.length, plan.txns.length], ['Messages', data.messages.length, plan.messages.length],
      ['Subscriptions', data.subs.length, plan.subs.length], ['Debts', data.debts.length, plan.debts.length], ['People', data.people.length, plan.people.length],
    ]
    return (
      <div className="scroll">
        <Header title="Check this backup" />
        <p className="sub">Created {formatDate(created)}. Nothing has changed yet.</p>
        <div className="panel">{rows.map(([label, inFile, fresh]) => <div key={label} className="row"><span className="m t">{label}</span><span className="sub tnum">{inFile} in file, {fresh} new</span></div>)}</div>
        {plan.conflicts > 0 && <div className="hint"><b>{plan.conflicts} {plan.conflicts === 1 ? 'record differs' : 'records differ'} from this phone.</b> Merging keeps the phone's version unless you choose the backup's below.</div>}
        {plan.differences.length > 0 && (
          <>
            <div className="sec"><h3>Differs from this phone</h3></div>
            <div className="panel">
              {plan.differences.map((x) => (
                <label key={x.key} className="row" style={{ alignItems: 'flex-start' }}>
                  <span className="m">
                    <div className="s">Phone: {x.phone}</div>
                    <div className="s">Backup: {x.backup}</div>
                  </span>
                  <input type="checkbox" aria-label="Use the backup's version" checked={useBackup.includes(x.key)} onChange={(e) => setUseBackup((keys) => (e.target.checked ? [...keys, x.key] : keys.filter((k) => k !== x.key)))} />
                </label>
              ))}
            </div>
            <p className="sub">Tick a record to use the backup's version of it. {plan.conflicts - plan.skipped.length > plan.differences.length ? `Only the first ${plan.differences.length} are shown; the rest keep the phone's version.` : ''}</p>
          </>
        )}
        {plan.skipped.length > 0 && (
          <>
            <div className="sec"><h3>Can't be added</h3></div>
            <div className="panel">
              {plan.skipped.map((x) => <div key={`${x.collection}/${x.id}`} className="row"><span className="m"><div className="t" style={{ fontWeight: 600 }}>{x.label}</div><div className="s">{x.reason}</div></span></div>)}
            </div>
          </>
        )}
        <div className="card" style={{ marginTop: 12 }}>
          <b>Merge</b>
          <p className="sub" style={{ margin: '6px 0 10px' }}>Adds what is new. Nothing on this phone is removed.</p>
          <button className="btn" style={{ margin: 0 }} onClick={() => { if (update((s) => applyMerge(s, mergePlan(s, data), data, useBackup), 'Backup merged')) tab('home') }}>{useBackup.length ? `Merge, using the backup for ${useBackup.length}` : 'Merge into this phone'}</button>
        </div>
        <div className="card">
          <b>Replace</b>
          <p className="sub" style={{ margin: '6px 0 10px' }}>Deletes everything on this phone and uses the backup instead.</p>
          {confirming ? (
            <>
              <div className="hint" style={{ margin: '0 0 10px' }}>{state.txns.length} entries on this phone will be deleted. Kaasu keeps a copy from before in Settings, but export first if you may need them.</div>
              <button className="btn" disabled={replacing} style={{ margin: 0, background: 'var(--out)', color: '#32100a' }} onClick={() => void replace(data)}>{replacing ? 'Keeping a copy' : 'Delete and replace'}</button>
            </>
          ) : <button className="btn alt" style={{ margin: 0 }} onClick={() => setConfirming(true)}>Replace everything</button>}
        </div>
      </div>
    )
  }

  return (
    <div className="scroll">
      <Header title="Import" />
      <p className="sub">Open a Kaasu backup. You'll see what's inside before anything changes.</p>
      <label className="f" htmlFor="bfile">Backup file</label>
      <input className="i" id="bfile" ref={fileInput} type="file" onChange={(e) => void pick(e.target.files?.[0])} />
      {fileName && <p className="sub">Selected {fileName}</p>}
      <label className="f" htmlFor="rpw">Backup password</label>
      <input className="i" id="rpw" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
      {error && <div className="hint" role="alert" style={{ background: '#5a2a2f', color: '#ffd6cf' }}>{error}</div>}
      <button className="btn" disabled={busy || !text} onClick={() => void open()}>{busy ? 'Opening backup' : 'Open backup'}</button>
    </div>
  )
}

