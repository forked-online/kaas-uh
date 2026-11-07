import { describe, expect, it } from 'vitest'
import { formatInr, isZeroText, parseRupees } from './money'

describe('money', () => {
  it.each([['50', 5000], ['50.5', 5050], ['0.29', 29], ['1,234.56', 123456], [' 7 ', 700]])('parses %s', (text, paise) => {
    expect(parseRupees(text)).toBe(paise)
  })
  it.each(['', '0', '-5', '1.234', 'abc', '1e5', '99999999999999'])('rejects %s', (text) => {
    expect(parseRupees(text)).toBeNull()
  })
  it.each(['', ' ', '0', '0.00', '00', '.0'])('treats %j as no budget', (text) => {
    expect(isZeroText(text)).toBe(true)
  })
  it('does not treat an amount as zero', () => {
    expect(isZeroText('0.5')).toBe(false)
  })
  it('formats with Indian grouping', () => {
    expect(formatInr(12345678)).toBe('₹1,23,456.78')
    expect(formatInr(5000)).toBe('₹50')
  })
})
