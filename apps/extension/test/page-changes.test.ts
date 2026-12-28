import { expect, test } from 'bun:test'

import { holdsText } from '../src/background/page-changes'

test('a mask may add separators, never change the value', () => {
  for (const [value, sent] of [
    ['Olá  ', 'olá'],
    ['(11) 98765-4321', '11987654321'],
    ['123.456.789-01', '12345678901'],
    ['12.345.678/0001-90', '12345678000190'],
    ['23/12/2026', '23122026'],
    ['1.050', '1050'],
    ['', ''],
  ] as const) {
    expect([value, holdsText(value, sent)]).toEqual([value, true])
  }
  for (const [value, sent] of [
    ['10,50', '1050'],
    ['10.50', '1050'],
    ['1050', '10.50'],
    ['-5', '5'],
    ['1198765', '11987654321'],
    ['', 'Ana'],
    ['Ana', ''],
  ] as const) {
    expect([value, holdsText(value, sent)]).toEqual([value, false])
  }
})

test('typed text joins what was there', () => {
  expect(holdsText('Olá, Ana', 'Ana', 'Olá, ')).toBe(true)
  expect(holdsText('Oi Ana!', 'Ana', 'Oi !')).toBe(true)
  expect(holdsText('Olá, ', 'Ana', 'Olá, ')).toBe(false)
  expect(holdsText('Ana', 'Ana', 'Ana')).toBe(false)
})
