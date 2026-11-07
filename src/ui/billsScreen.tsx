import { useMemo } from 'react'
import { answerBillSender, billPaymentCandidates, MAX_OPEN_BILLS, setBillStatus } from '../domain/bills'
import { formatDate } from '../domain/dates'
import { formatInr } from '../domain/money'
import { useStore } from '../store/AppStore'
import { Header } from './parts'

export function BillsScreen() {
  const { state, update } = useStore()
  const messages = useMemo(() => new Map(state.messages.map((m) => [m.id, m])), [state.messages])
  const bills = [...state.bills].sort((a, b) => b.receivedAt - a.receivedAt)
  return <div className="scroll">
    <Header title="Bills" />
    <p className="sub">Bills are separate from your spending. Confirm a sender before reminders are scheduled.</p>
    {bills.filter((b) => b.status === 'active' || b.status === 'pending-confirm').length >= MAX_OPEN_BILLS && <p className="hint" role="alert">Bill storage is full. Mark bills paid or dismiss them before new bills can be kept.</p>}
    {bills.length === 0 && <p className="empty">No bills yet.</p>}
    {bills.map((bill) => {
      const matching = billPaymentCandidates(state, bill, messages).length > 0
      return <div className="card" key={bill.id}>
        <b>{bill.sender}{bill.account ? ` · ${bill.account}` : ''}</b>
        <p className="sub">{formatInr(bill.amount)} · {bill.dueDate ? `Due ${formatDate(bill.dueDate)}` : 'Due date not recognised'} · {bill.status}</p>
        {bill.status === 'pending-confirm' && <><p className="sub">Does this sender send bills? Promotions can look similar.</p><button className="btn" onClick={() => update((s) => answerBillSender(s, bill.sender, true, Date.now()), 'Bill sender confirmed')}>Yes, track bills</button><button className="btn alt" onClick={() => update((s) => answerBillSender(s, bill.sender, false, Date.now()), 'Sender declined')}>No, dismiss</button></>}
        {bill.status === 'active' && <>{matching && <p className="hint">A logged payment may match. Mark this bill paid?</p>}<button className="btn" onClick={() => update((s) => setBillStatus(s, bill.id, 'paid', Date.now()), 'Bill marked paid')}>Mark paid</button><button className="btn alt" onClick={() => update((s) => setBillStatus(s, bill.id, 'dismissed', Date.now()), 'Bill dismissed')}>Dismiss</button></>}
      </div>
    })}
  </div>
}
