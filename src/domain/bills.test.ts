import { expect, it } from 'vitest'
import { parseSms } from './parser'
import { answerBillSender, billCandidates, billPaymentCandidates, setBillStatus } from './bills'
import { addManualTxn, emptyState, ingestInbox, monthTotals, logMessage } from './ledger'
import { plannedReminders } from './reminders'
import { applyMerge, createBackup, mergePlan, openBackup } from './backup'
import { previewIntake } from './intake'

it('recognises an invented bill without treating it as a payment', () => {
  expect(parseSms('Payment due Rs 1,250.00 on 2026-12-15 for card XX4321')).toMatchObject({
    kind: 'bill', amount: 1250, dueDate: null, account: '4321',
  })
})

it.each(['15-12-2026', '15/12/26', '15 Dec 2026', 'Dec 15, 2026', '15-Dec-26'])(
  'parses invented due date %s', (date) => {
    expect(parseSms(`Total due Rs 1250, due on ${date}`)).toMatchObject({ kind: 'bill', amount: 1250, dueDate: '2026-12-15' })
  },
)

it('does not turn completed payments or offers into bills', () => {
  expect(parseSms('Rs 5000 paid. Next due on 15-12-2026')).toMatchObject({ kind: 'transaction' })
  expect(parseSms('Offer: payment due Rs 500 on 15-12-2026')).toMatchObject({ kind: 'skipped' })
  expect(parseSms('Rs 500 will be debited on 15-12-2026')).toMatchObject({ kind: 'skipped' })
})

it('keeps an undated bill, rejects an impossible date and prefers total due', () => {
  expect(parseSms('Minimum due Rs 50. Total due Rs 1250 due on 31-02-2026')).toMatchObject({ kind: 'bill', amount: 1250, dueDate: null })
  expect(parseSms('Minimum due Rs 50. Rs 1250 total due on 15-12-2026')).toMatchObject({ kind: 'bill', amount: 1250, dueDate: '2026-12-15' })
})

const received = new Date('2026-12-01T10:00:00').getTime()
const sms = (id: string, amount = 1250, date = received) => ({ id, address: 'VM-FAKEBK', body: `Total due Rs ${amount} due on 15-12-2026 card XX4321`, date })

it('stores bills separately, merges updates, and confirms each sender only once', () => {
  const original = emptyState()
  const first = ingestInbox(original, [sms('1')], received).state
  expect(first.messages).toEqual([])
  expect(first.bills).toMatchObject([{ sender: 'FAKEBK', amount: 125000, dueDate: '2026-12-15', status: 'pending-confirm' }])
  expect(monthTotals(first, '2026-12')).toEqual(monthTotals(original, '2026-12'))
  expect(plannedReminders(first, received).filter((r) => r.route === 'bills')).toEqual([])
  const merged = ingestInbox(first, [sms('2', 1300, received + 1000)], received + 1000).state
  expect(merged.bills).toHaveLength(1)
  expect(merged.bills[0]?.amount).toBe(130000)
  const confirmed = answerBillSender(merged, 'FAKEBK', true, received + 2000)
  expect(confirmed.bills[0]?.status).toBe('active')
  expect(plannedReminders(confirmed, received).filter((r) => r.route === 'bills')).toHaveLength(2)
  const paid = setBillStatus(confirmed, confirmed.bills[0]!.id, 'paid', received + 3000)
  expect(plannedReminders(paid, received).filter((r) => r.route === 'bills')).toEqual([])
})

it('does not revive declined bills or offer future bills from a declined sender', () => {
  const first = ingestInbox(emptyState(), [sms('1')], received).state
  const declined = answerBillSender(first, 'FAKEBK', false, received)
  const again = ingestInbox(declined, [sms('1'), sms('2')], received + 1000).state
  expect(again.bills).toHaveLength(1)
  expect(again.bills[0]?.status).toBe('dismissed')
})

it('suggests an active bill for a logged matching payment, without paying it automatically', () => {
  let s = ingestInbox(emptyState(), [sms('1')], received).state
  s = answerBillSender(s, 'FAKEBK', true, received)
  const payment = { id: '2', address: 'VM-FAKEBK', body: 'Rs 1300 debited from card XX4321 to INVENTED', date: new Date('2026-12-08T10:00:00').getTime() }
  s = ingestInbox(s, [payment], received).state
  expect(billCandidates(s, s.messages[0]!)).toHaveLength(1)
  s = logMessage(s, s.messages[0]!.id, { kind: 'expense', categoryId: 'bill', note: '', remember: false })
  expect(s.bills[0]?.status).toBe('active')
})

it('round-trips the separate bill through encrypted backup', async () => {
  const s = ingestInbox(emptyState(), [sms('1')], received).state
  const opened = await openBackup(await createBackup(s, 'invented password', '2026-12-01'), 'invented password')
  expect(opened.data.bills).toEqual(s.bills)
})

it('includes bill records in the consent preview without counting them as payments or skips', () => {
  expect(previewIntake(emptyState(), [sms('1')], received)).toMatchObject({ read: 1, added: 0, skipped: 0, bills: 1 })
})

it('merges undated repeated amounts within seven days but not different statements', () => {
  const undated = (id: string, date: number) => ({ ...sms(id, 1250, date), body: 'Payment due Rs 1250 card XX4321' })
  const s = ingestInbox(emptyState(), [undated('1', received), undated('2', received + 6 * 86400000), undated('3', received + 14 * 86400000)], received).state
  expect(s.bills).toHaveLength(2)
  expect(s.bills.every((b) => b.dueDate === null)).toBe(true)
})

it('does not let an old repeated message undo a newer amount', () => {
  const s = ingestInbox(emptyState(), [sms('1'), sms('2', 1300, received + 1000)], received + 1000).state
  const rescanned = ingestInbox(s, [sms('1')], received + 2000).state
  expect(rescanned.bills[0]?.amount).toBe(130000)
})

it('only suggests equal amounts within the seven-day window when accounts do not match', () => {
  let s = ingestInbox(emptyState(), [sms('1')], received).state
  s = answerBillSender(s, 'FAKEBK', true, received)
  const m = { id: 'm', nativeId: '2', from: 'VM-OTHER', body: '', receivedAt: new Date('2026-12-08T10:00:00').getTime(), status: 'logged' as const, amount: 125000, type: 'out' as const, ref: null, account: null, payee: 'Invented' }
  expect(billCandidates(s, m)).toHaveLength(1)
  expect(billCandidates(s, { ...m, receivedAt: m.receivedAt - 86400000 })).toEqual([])
})

it('resolves yearless dates from the received date, including leap and invalid days', () => {
  const message = (body: string, date: string) => ingestInbox(emptyState(), [{ id: 'date', address: 'VM-FAKEBK', body: `Payment due Rs 500 due on ${body}`, date: new Date(`${date}T10:00:00`).getTime() }], received).state.bills[0]?.dueDate
  expect(message('5 Jan', '2026-12-01')).toBe('2027-01-05')
  expect(message('29 Feb', '2024-01-01')).toBe('2024-02-29')
  expect(message('31 Feb', '2026-01-01')).toBeNull()
  expect(message('1 Nov', '2026-12-01')).toBe('2026-11-01')
})

it('keeps the phone bill when a backup has the same statement under another id', async () => {
  const phone = ingestInbox(emptyState(), [sms('1')], received).state
  const duplicate = { ...phone.bills[0]!, id: 'other-id', nativeId: 'other-native', amount: 140000 }
  const source = { ...phone, bills: [duplicate] }
  const { data } = await openBackup(await createBackup(source, 'invented password', '2026-12-01'), 'invented password')
  const plan = mergePlan(phone, data)
  expect(plan.conflicts).toBeGreaterThan(0)
  expect(applyMerge(phone, plan, data).bills).toEqual(phone.bills)
})

it('rejects damaged bill fields in backup without throwing a type error', async () => {
  const s = ingestInbox(emptyState(), [sms('1')], received).state
  const damaged = { ...s, bills: [{ ...s.bills[0]!, sender: null }] } as unknown as typeof s
  await expect(openBackup(await createBackup(damaged, 'invented password', '2026-12-01'), 'invented password')).rejects.toThrow('invalid data: bill')
})

it('schedules both distinct reminders on their intended local mornings and clears dismissed bills', () => {
  let s = ingestInbox(emptyState(), [sms('1')], received).state
  s = answerBillSender(s, 'FAKEBK', true, received)
  const reminders = plannedReminders(s, received).filter((r) => r.route === 'bills')
  expect(reminders.map((r) => r.at)).toEqual([new Date('2026-12-12T09:00:00').getTime(), new Date('2026-12-15T09:00:00').getTime()])
  expect(new Set(reminders.map((r) => r.id)).size).toBe(2)
  expect(plannedReminders(setBillStatus(s, s.bills[0]!.id, 'dismissed', received), received).filter((r) => r.route === 'bills')).toEqual([])
})

it('automatically activates later statements only after sender confirmation', () => {
  let s = ingestInbox(emptyState(), [sms('1')], received).state
  s = answerBillSender(s, 'FAKEBK', true, received)
  const next = { ...sms('2'), body: 'Payment due Rs 700 due on 15-01-2027 card XX4321' }
  s = ingestInbox(s, [next], received).state
  expect(s.bills).toHaveLength(2)
  expect(s.bills[1]?.status).toBe('active')
})

it('suggests a matching manually logged payment on the bills screen', () => {
  let s = ingestInbox(emptyState(), [sms('1')], received).state
  s = answerBillSender(s, 'FAKEBK', true, received)
  s = addManualTxn(s, { type: 'out', amount: 125000, categoryId: 'bill', payee: 'Invented', note: '', date: '2026-12-14' })
  expect(billPaymentCandidates(s, s.bills[0]!).map((t) => t.id)).toEqual([s.txns[0]!.id])
})

it('caps open bills and evicts the oldest closed history when needed', () => {
  const seed = ingestInbox(emptyState(), [sms('1')], received).state
  const bill = seed.bills[0]!
  const open = Array.from({ length: 500 }, (_, i) => ({ ...bill, id: `open-${i}`, nativeId: `open-${i}`, dueDate: null, amount: i + 1 }))
  expect(ingestInbox({ ...seed, bills: open }, [sms('new')], received).state.bills).toHaveLength(500)
  const history = Array.from({ length: 1000 }, (_, i) => ({ ...bill, id: `old-${i}`, nativeId: `old-${i}`, dueDate: null, amount: i + 1, status: 'paid' as const, updatedAt: i }))
  const result = ingestInbox({ ...seed, bills: history }, [sms('new')], received).state.bills
  expect(result).toHaveLength(1000)
  expect(result.some((b) => b.id === 'old-0')).toBe(false)
  expect(result.some((b) => b.nativeId === 'new')).toBe(true)
})
