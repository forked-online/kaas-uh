import { describe, expect, it } from 'vitest'
import { applyReplace, createBackup, mergePlan, openBackup } from './backup'
import { emptyState, ingestInbox, monthTotals, suggestDecision } from './ledger'
import { parseSms } from './parser'
import type { Txn } from './types'

const message = (body: string) => ingestInbox(emptyState(), [{ id: '1', address: 'XX-FAKEBK', body, date: new Date('2026-01-01T12:00:00').getTime() }], 1).state
const credit = (id: string): Txn => ({ id, type: 'in', amount: Number.MAX_SAFE_INTEGER, categoryId: 'cash-adjustment', payee: 'Cash adjustment', note: '', date: '2026-01-01', source: 'manual', cashKind: 'adjustment-in' })

describe('cash review regressions', () => {
  it.each([
    'Rs 450 spent on card XX1234 at INVENTEDSHOP. Daily ATM withdrawal limit Rs 40000.',
    'Rs 450 paid to invented@upi. Ref 123456789012. For cash withdrawal at shops use UPI.',
  ])('does not suggest cash for an unrelated withdrawal reference: %s', (body) => {
    const s = message(body)
    expect(suggestDecision(s, s.messages[0]!).kind).toBe('expense')
  })

  it.each([
    'Withdrawal of Rs 300 from PF account credited to your bank',
    'Rs 300 credited to your account before Rs 100 withdrawn at ATM',
  ])('keeps an unrelated withdrawal credit as money in: %s', (body) => {
    const parsed = parseSms(body)
    expect(parsed.kind).toBe('transaction')
    if (parsed.kind === 'transaction') expect(parsed.type).toBe('in')
  })

  it('does not treat a received withdrawal request as cash or money out', () => {
    const s = message('Your withdrawal request of Rs 500 is received')
    expect(s.messages.every((m) => m.type === 'in' && suggestDecision(s, m).kind !== 'cash')).toBe(true)
  })

  it.each([
    'Rs 2000 withdrawn from a/c XX1234 at ATM INVENTED',
    'ATM withdrawal of Rs 1000 from a/c XX1234',
  ])('suggests cash for an invented ATM withdrawal: %s', (body) => {
    const s = message(body)
    expect(suggestDecision(s, s.messages[0]!).kind).toBe('cash')
  })

  it('excludes a pending withdrawal from unlogged spending', () => {
    const s = message('Rs 2000 withdrawn from a/c XX1234 at ATM INVENTED')
    expect(monthTotals(s, '2026-01').unlogged).toBe(0)
  })

  it('rejects an encrypted backup with an unsafe cash balance', async () => {
    const s = { ...emptyState(), txns: [credit('a'), credit('b')] }
    await expect(openBackup(await createBackup(s, 'invented', '2026-01-01'), 'invented')).rejects.toThrow('cash balance')
  })

  it('rejects a merge that would overflow a valid balance', () => {
    const local = { ...emptyState(), txns: [credit('a')] }
    const incoming = { ...emptyState(), txns: [credit('b')] }
    expect(() => mergePlan(local, incoming)).toThrow('cash balance')
  })

  it('rejects a replacement with an unsafe cash balance', () => {
    const incoming = { ...emptyState(), txns: [credit('a'), credit('b')] }
    expect(() => applyReplace(emptyState(), incoming)).toThrow('cash balance')
  })
})
