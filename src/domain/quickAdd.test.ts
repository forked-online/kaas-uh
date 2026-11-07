import { describe, expect, it } from 'vitest'
import { addManualTxn, emptyState } from './ledger'
import { parseQuickAdd } from './quickAdd'
import type { AppState } from './types'

const TODAY = '2026-11-07'
const state = (rules: Record<string, string> = {}): AppState => ({ ...emptyState(), rules })
const read = (phrase: string, rules?: Record<string, string>) => parseQuickAdd(state(rules), phrase, TODAY)

describe('parseQuickAdd', () => {
  it.each([
    ['tea 20', { amount: 2000, type: 'out', payee: 'tea', date: TODAY }],
    ['uber 350 yesterday', { amount: 35000, type: 'out', payee: 'uber', date: '2026-11-06' }],
    ['+5000 salary', { amount: 500000, type: 'in', payee: 'salary', date: TODAY }],
    ['chai 12.5', { amount: 1250, type: 'out', payee: 'chai', date: TODAY }],
    ['lunch 1,250.50', { amount: 125050, type: 'out', payee: 'lunch', date: TODAY }],
    ['cab 1,25,000', { amount: 12500000, type: 'out', payee: 'cab', date: TODAY }],
    ['-300 tea', { amount: 30000, type: 'out', payee: 'tea', date: TODAY }],
    ['rent 12000 2026-11-01', { amount: 1200000, type: 'out', payee: 'rent', date: '2026-11-01' }],
    ['tea 20 today', { amount: 2000, type: 'out', payee: 'tea', date: TODAY }],
    ['  Tea   20  ', { amount: 2000, type: 'out', payee: 'Tea', date: TODAY }],
  ])('reads %s', (phrase, draft) => {
    expect(read(phrase)).toEqual({ ok: true, draft, categoryId: null, fromRule: false })
  })

  it('uses a saved rule for the category', () => {
    expect(read('tea 20', { tea: 'food' })).toEqual({
      ok: true,
      draft: { amount: 2000, type: 'out', payee: 'tea', date: TODAY },
      categoryId: 'food',
      fromRule: true,
    })
  })

  it('ignores a rule for the other direction', () => {
    expect(read('+5000 salary', { salary: 'food' })).toMatchObject({ ok: true, categoryId: null, fromRule: false })
  })

  it('ignores a rule whose category no longer exists', () => {
    expect(read('tea 20', { tea: 'gone' })).toMatchObject({ ok: true, categoryId: null, fromRule: false })
  })

  it('ignores a rule too short to be safe', () => {
    expect(read('tea 20', { te: 'food' })).toMatchObject({ ok: true, categoryId: null, fromRule: false })
  })

  it('saves through addManualTxn', () => {
    const result = read('tea 20', { tea: 'food' })
    if (!result.ok || !result.categoryId) throw new Error('expected a ready draft')
    const s = addManualTxn(emptyState(), { ...result.draft, categoryId: result.categoryId, note: '' })
    expect(s.txns[0]).toMatchObject({ amount: 2000, categoryId: 'food', payee: 'tea', source: 'manual', date: TODAY })
  })
})

describe('parseQuickAdd refuses to guess', () => {
  it.each([
    ['tea', 'amount'],
    ['20', 'what'],
    ['tea 20 30', 'one amount'],
    ['tea 20.999', 'amount'],
    ['tea 1,2,3', 'amount'],
    ['tea 0', 'amount'],
    ['tea 20 today yesterday', 'one date'],
    ['tea 20 2026-02-30', 'date'],
    ['+5000', 'what'],
  ])('rejects %s', (phrase, reason) => {
    const result = read(phrase)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason.toLowerCase()).toContain(reason)
  })

  it('rejects very long input without hanging', () => {
    const result = read('a'.repeat(100_000))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toContain('120')
  })
})
