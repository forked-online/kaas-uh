import { useMemo, useState } from 'react'
import { formatDate, formatMonth } from '../domain/dates'
import { categoryOf } from '../domain/ledger'
import { formatInr } from '../domain/money'
import { canonicalPayee, mergePayee, payeeHistory, savePayeeRule, unmergePayee } from '../domain/payees'
import { useStore } from '../store/AppStore'
import { Header, TxnRow } from './parts'
import { Missing } from './moneyScreens'

export function PayeeScreen() {
  const { state, route, update } = useStore()
  const [category, setCategory] = useState('')
  const entry = state.txns.find((t) => t.id === route.id)
  const { name, history, aliases, candidates } = useMemo(() => {
    const parents = new Map(state.payeeAliases.map((a) => [a.alias, a.name]))
    const canonical = (value: string) => canonicalPayee(state, value, parents)
    const name = canonical(entry?.payee ?? '')
    return { name, history: payeeHistory(state, name, parents), aliases: state.payeeAliases.filter((a) => canonical(a.name) === name), candidates: [...new Set(state.txns.map((t) => canonical(t.payee)))].filter((n) => n.trim() && n.trim().toLowerCase() !== 'unknown payee' && n !== name) }
  }, [state.payeeAliases, state.txns, entry?.payee])
  if (!entry || !entry.payee.trim() || entry.payee.trim().toLowerCase() === 'unknown payee') return <Missing />
  const direction = history.entries.some((t) => t.type === 'out') ? 'out' : 'in'
  return <div className="scroll">
    <Header title={name} />
    <div className="card"><b>Lifetime</b>{history.overflow ? <p role="alert">Totals are too large to display accurately.</p> : <><p>Spent {formatInr(history.spent)} · Received {formatInr(history.received)}</p><p>Lent {formatInr(history.lent)} · Repaid {formatInr(history.repaid)}</p><p>Average spending {formatInr(history.average)}</p></>}<p>{history.count} entries included in totals</p><p className="sub">Last payment: {history.last ? formatDate(history.last) : 'None'}. Linked refunds reduce the original purchase.</p></div>
    {!history.overflow && <><h3>Monthly spending</h3>{history.months.map((m) => <p key={m.month}>{formatMonth(m.month)}: {formatInr(m.spent)}</p>)}
    <h3>Category mix</h3>{history.categories.map((c) => <p key={c.id}>{categoryOf(state, c.id).name}: {formatInr(c.amount)}</p>)}</>}
    <h3>Names merged</h3><p className="sub">Entries keep their original names. Remove a name to separate it again.</p>
    {aliases.map((a) => <div className="card" key={a.id}>{a.alias} → {a.name} <button onClick={() => update((s) => unmergePayee(s, a.alias), 'Name separated')}>Remove</button></div>)}
    {candidates.length > 0 && <><label className="f" htmlFor="merge">Merge another name</label><select className="i" id="merge" value="" onChange={(e) => { if (e.target.value) update((s) => mergePayee(s, name, e.target.value), 'Names merged') }}><option value="">Choose a name</option>{candidates.map((n) => <option key={n} value={n}>{n}</option>)}</select></>}
    <h3>Always use this</h3><p className="sub">Suggest a category for future messages matching this name.</p><select className="i" aria-label="Rule category" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Choose a category</option>{state.categories.filter((c) => c.kind === direction).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select><button className="btn alt" disabled={!category} onClick={() => update((s) => savePayeeRule(s, name, category), 'Rule saved')}>Save rule</button>
    <h3>Entries</h3><div className="panel">{[...history.entries].sort((a, b) => b.date.localeCompare(a.date)).map((t) => <TxnRow key={t.id} txn={t} />)}</div>
  </div>
}
