import { describe, expect, it } from 'vitest'
import cases from '../../android/app/src/test/resources/sender-cases.tsv?raw'
import { coreSender, isLikelyBank, isPersonalNumber, isValidCore, MAX_KNOWN_SENDERS, MAX_SENDERS, senderFilter, validKnownList, validSenderFilter, validSenderList } from './senders'

const table = cases.split('\n').filter((line) => line && !line.startsWith('#')).map((line) => line.split('\t') as [string, string])

describe('coreSender, with the cases SenderRulesTest.java also runs', () => {
  it('has cases', () => expect(table.length).toBeGreaterThan(30))
  it.each(table)('%j is %s', (address, expected) => {
    expect(coreSender(address)).toBe(expected === '-' ? null : expected)
  })
  it('gives a name that stays the same when read again, so it can be approved', () => {
    for (const [, expected] of table) if (expected !== '-') expect(coreSender(expected)).toBe(expected)
  })
  it('gives one name for the same bank whatever its prefix or suffix', () => {
    expect(new Set(['VM-HDFCBK', 'AD-HDFCBK', 'AD-HDFCBK-S'].map(coreSender)).size).toBe(1)
  })
  it('takes a very long hostile address in linear time', () => {
    expect(coreSender('-'.repeat(1_000_000))).toBeNull()
  })
})

describe('isPersonalNumber', () => {
  it.each(['9876543210', '+919876543210', '+91 98765 43210', '98765-43210'])('%s is personal', (x) => expect(isPersonalNumber(x)).toBe(true))
  it.each(['VM-HDFCBK', '56161', '123456789', 'HDFC1234567890'])('%s is not', (x) => expect(isPersonalNumber(x)).toBe(false))
})

describe('validSenderList', () => {
  it('accepts core names', () => expect(validSenderList(['HDFCBK', 'CDEF', '56161'])).toBe(true))
  it.each([
    ['empty', []], ['not a list', 'HDFCBK'], ['null', null], ['a raw header', ['VM-HDFCBK']], ['a personal number', ['9876543210']],
    ['a non-string', [5]], ['a blank', ['']], ['a long name', ['A'.repeat(65)]], ['too many', Array.from({ length: MAX_SENDERS + 1 }, (_, i) => `S${i}`)],
  ])('rejects %s', (_name, list) => expect(validSenderList(list)).toBe(false))
  it('accepts the most it allows', () => expect(validSenderList(Array.from({ length: MAX_SENDERS }, (_, i) => `S${i}`))).toBe(true))
})

describe('isValidCore', () => {
  it('only accepts what coreSender produces', () => {
    expect(isValidCore('HDFCBK')).toBe(true)
    expect(isValidCore('hdfcbk')).toBe(false)
    expect(isValidCore('AD-HDFCBK')).toBe(false)
    expect(isValidCore('9876543210')).toBe(false)
  })
})

describe('isLikelyBank', () => {
  it.each(['HDFCBK', 'SBIINB', 'ICICIB', 'AXISBK', 'INVENTBANK'])('suggests %s', (x) => expect(isLikelyBank(x)).toBe(true))
  it.each(['SWIGGY', 'PIZZAS', '56161', 'AB'])('does not suggest %s', (x) => expect(isLikelyBank(x)).toBe(false))
})

describe('searching for a sender', () => {
  it.each([['hdfc', 'HDFC'], [' Hdfc Bank ', 'HDFCBANK'], ['vm-hdfc', 'VMHDFC'], ['%', null], ['', null], ['A'.repeat(65), null]])('%j becomes %j', (text, expected) => {
    expect(senderFilter(text)).toBe(expected)
  })
  it('checks what native code would be sent', () => {
    expect(validSenderFilter('HDFC')).toBe(true)
    for (const bad of ['', 'hdfc', 'VM-HDFC', '%', 'A'.repeat(65), 5, null]) expect(validSenderFilter(bad)).toBe(false)
  })
})

describe('validKnownList', () => {
  it('allows an empty list, up to the most it allows', () => {
    expect(validKnownList([])).toBe(true)
    expect(validKnownList(Array.from({ length: MAX_KNOWN_SENDERS }, (_, i) => `S${i}`))).toBe(true)
  })
  it.each([['too many', Array.from({ length: MAX_KNOWN_SENDERS + 1 }, (_, i) => `S${i}`)], ['a raw header', ['VM-X']], ['a personal number', ['9876543210']], ['not a list', 'X']])('rejects %s', (_name, list) => {
    expect(validKnownList(list)).toBe(false)
  })
})
