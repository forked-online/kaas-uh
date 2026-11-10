import { useEffect, useState } from 'react'
import { formatDate, localDate } from '../domain/dates'
import type { SavedCopies } from '../store/AppStore'
import type { SnapshotInfo } from '../store/persist'

const errorText = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))
const REASONS: Record<SnapshotInfo['reason'], string> = { upgrade: 'Before an update changed your data', replace: 'Before Replace everything' }
const when = (at: number) => `${formatDate(localDate(new Date(at)))} at ${new Date(at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`

/** Used on Settings and on the "could not open your data" screen, so it takes no store. */
export function SavedCopiesList({ copies }: { copies: SavedCopies }) {
  const [list, setList] = useState<SnapshotInfo[] | null>(null)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    copies.list().then((x) => { if (active) setList(x) }).catch((cause: unknown) => { if (active) setError(errorText(cause)) })
    return () => { active = false }
  }, [copies])
  const restore = async (id: string) => {
    setBusy(true)
    setError('')
    try {
      await copies.restore(id)
    } catch (cause) {
      setError('Could not restore: ' + errorText(cause))
      setBusy(false)
    }
  }
  if (error) return <div className="hint" role="alert">{error}</div>
  if (!list) return null
  if (list.length === 0) return <p className="sub">No saved copies yet. Kaasu keeps one before an update changes your data, and before Replace everything.</p>
  return (
    <div className="panel">
      {list.map((x) => (
        <div key={x.id} className="row" style={{ flexWrap: 'wrap' }}>
          <span className="m"><div className="t">{REASONS[x.reason]}</div><div className="s">{when(x.at)} · {x.count} records</div></span>
          {confirming === x.id ? (
            <div style={{ width: '100%', marginTop: 8 }}>
              <div className="hint" style={{ margin: '0 0 8px' }}>Everything on this phone now is replaced by this copy, and is not kept. Export a backup first if you may need it.</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn" disabled={busy} style={{ margin: 0, background: 'var(--out)', color: '#32100a' }} onClick={() => void restore(x.id)}>{busy ? 'Restoring' : 'Replace my data with this'}</button>
                <button className="btn alt" disabled={busy} style={{ margin: 0 }} onClick={() => setConfirming(null)}>Cancel</button>
              </div>
            </div>
          ) : <button className="sub" style={{ fontWeight: 700 }} onClick={() => setConfirming(x.id)}>Restore</button>}
        </div>
      ))}
    </div>
  )
}
