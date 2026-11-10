import { diffDays, formatDate, localDate } from '../domain/dates'
import { categoryOf, debtLeft, subscriptionStatus } from '../domain/ledger'
import { formatInr } from '../domain/money'
import type { AppState, Debt, Direction, Subscription, Txn } from '../domain/types'
import { SmsInbox } from '../native/smsInbox'
import { useStore, type Screen } from '../store/AppStore'

const ICONS: Record<string, string> = {
  home: 'M3 11l9-8 9 8M5 10v10h14V10', list: 'M4 6h16M4 12h16M4 18h10',
  repeat: 'M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3',
  people: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M16 3.5a4 4 0 0 1 0 7M18 15c2.5.7 4 2.800 4 6',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2', gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  plus: 'M12 5v14M5 12h14', back: 'M15 5l-7 7 7 7', close: 'M6 6l12 12M18 6L6 18', next: 'M9 5l7 7-7 7',
  food: 'M7 3v8a3 3 0 0 0 3 3v7M4 3v5M10 3v5M17 3c-2 2-3 5-3 8h3v10', groc: 'M6 7h12l1 14H5L6 7zM9 10V6a3 3 0 0 1 6 0v4',
  trav: 'M5 16V7a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM5 12h14M8 18v3M16 18v3', bill: 'M6 3h12v18l-3-2-3 2-3-2-3 2V3zM9 8h6M9 12h6',
  subs: 'M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3', shop: 'M4 8h16l-1 13H5L4 8zM8 8l4-5 4 5',
  health: 'M12 21s-8-5-8-11a4.500 4.500 0 0 1 8-3 4.500 4.500 0 0 1 8 3c0 6-8 11-8 11z', fun: 'M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4V7zM14 7v10', misc: 'M5 12h.01M12 12h.01M19 12h.01',
  sal: 'M3 7h18v12H3zM3 11h18M16 15h2', free: 'M12 3l2.500 6 6.500.5-5 4.200 1.500 6.300-5.500-3.500L6.500 20 8 13.700 3 9.500 9.500 9z',
  refund: 'M4 9h11a5 5 0 0 1 0 10H9M4 9l4-4M4 9l4 4', gift: 'M4 11h16v10H4zM2 7h20v4H2zM12 7v14M12 7S10 2 7.500 3 9 7 12 7zM12 7s2-5 4.500-4S15 7 12 7z',
  lent: 'M7 17L17 7M9 7h8v8', repay: 'M17 7L7 17M15 17H7V9',
}

export const Icon = ({ name, size = 20 }: { name: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={ICONS[name] ?? ICONS.misc} />
  </svg>
)

export function Tile({ categoryId }: { categoryId: string }) {
  const { state } = useStore()
  return <span className="tile" style={{ '--c': categoryOf(state, categoryId).color } as React.CSSProperties}><Icon name={categoryId} /></span>
}

export const initials = (name: string) => name.split(/\s+/).map((w) => w[0] ?? '').slice(0, 2).join('').toUpperCase()

export function Header({ title, backButton = true, right }: { title: string; backButton?: boolean; right?: React.ReactNode }) {
  const { back } = useStore()
  return (
    <div className="top">
      {backButton && <button className="round" onClick={back} aria-label="Back"><Icon name="back" /></button>}
      <h2>{title}</h2>
      {right}
    </div>
  )
}

const TABS: [Screen, string, string][] = [['home', 'Home', 'home'], ['activity', 'Activity', 'list'], ['subs', 'Subs', 'repeat'], ['debts', 'Debts', 'people'], ['insights', 'Insights', 'chart']]
export function Tabs() {
  const { route, tab } = useStore()
  return (
    <nav className="tabs">
      {TABS.map(([screen, label, icon]) => (
        <button key={screen} className={route.screen === screen ? 'on' : ''} aria-current={route.screen === screen ? 'page' : undefined} onClick={() => tab(screen)}>
          <Icon name={icon} size={21} />{label}
        </button>
      ))}
    </nav>
  )
}
export function Fab() {
  const { go } = useStore()
  return <button className="fab" onClick={() => go('add')} aria-label="Add entry"><Icon name="plus" size={26} /></button>
}

export function CategoryGrid({ kind, value, onChange }: { kind: Direction; value: string | null; onChange: (id: string) => void }) {
  const { state } = useStore()
  return (
    <div className="cats">
      {state.categories.filter((c) => c.kind === kind && c.id !== 'settlement-out' && c.id !== 'settlement-in').map((c) => (
        <button key={c.id} className={`cat ${value === c.id ? 'on' : ''}`} aria-pressed={value === c.id} onClick={() => onChange(c.id)}>
          <Tile categoryId={c.id} />{c.name}
        </button>
      ))}
    </div>
  )
}

export function Segment<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (value: T) => void }) {
  return (
    <div className="seg">
      {options.map(([v, label]) => <button key={v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{label}</button>)}
    </div>
  )
}

export function TxnRow({ txn }: { txn: Txn }) {
  const { state, go } = useStore()
  const known = txn.payee.trim() && txn.payee.trim().toLowerCase() !== 'unknown payee'
  return (
    <div className="row txn-row">
      <button className="txn-entry" aria-label={`Open entry for ${txn.payee}`} onClick={() => go('txn', txn.id)}>
        <Tile categoryId={txn.categoryId} />
        <span className="m"><span className={`t ${known ? 'payee-space' : ''}`}>{txn.payee}</span><span className="s">{txn.note || categoryOf(state, txn.categoryId).name}</span></span>
        <span className={`a ${txn.type}`}>{txn.type === 'out' ? '−' : '+'}{formatInr(txn.amount)}</span>
      </button>
      {known && <button className="payee-link" onClick={() => go('payee', txn.id)}>{txn.payee}</button>}
    </div>
  )
}

export function DebtRow({ debt }: { debt: Debt }) {
  const { go } = useStore()
  const days = diffDays(debt.nextAsk, localDate())
  return (
    <button className="row" onClick={() => go('debt', debt.id)}>
      <span className="av">{initials(debt.person)}</span>
      <span className="m"><div className="t">{debt.person}</div><div className="s">{debt.note}</div></span>
      <span style={{ textAlign: 'right' }}>
        <div className="a">{formatInr(debtLeft(debt))}</div>
        <span className={`pill ${days <= 0 ? 'due' : ''}`}>{days === 0 ? 'Ask today' : days < 0 ? `Ask, ${-days}d late` : `Ask ${formatDate(debt.nextAsk)}`}</span>
      </span>
    </button>
  )
}

export function subscriptionLabel(sub: Subscription): [string, string] {
  switch (subscriptionStatus(sub)) {
    case 'paused': return ['Paused', '']
    case 'late': return ['No charge seen', 'warn']
    case 'today': return ['Due today', 'warn']
    default: return [formatDate(sub.next), '']
  }
}

export function SubRow({ sub }: { sub: Subscription }) {
  const { go } = useStore()
  const [label, tone] = subscriptionLabel(sub)
  return (
    <button className="row" style={sub.active ? undefined : { opacity: 0.55 }} onClick={() => go('sub', sub.id)}>
      <span className="av">{initials(sub.name)}</span>
      <span className="m"><div className="t">{sub.name}</div><div className="s">{sub.cycle}</div></span>
      <span style={{ textAlign: 'right' }}><div className="a">{formatInr(sub.amount)}</div><span className={`pill ${tone}`}>{label}</span></span>
    </button>
  )
}

export function BlockedSmsCard({ retry }: { retry: string }) {
  return (
    <div className="card" role="alert">
      <b>Android blocked SMS access</b>
      <ol className="steps">
        <li>Open App settings below.</li>
        <li>Tap the ⋮ menu and choose Allow restricted settings. Wording varies by phone.</li>
        <li>Come back and {retry}.</li>
      </ol>
      <button className="btn alt" onClick={() => void SmsInbox.openAppSettings()}>Open App settings</button>
    </div>
  )
}

export const stateTxnsByDate = (s: AppState) => [...s.txns].sort((a, b) => b.date.localeCompare(a.date))
