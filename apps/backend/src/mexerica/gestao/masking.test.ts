import { expect, test } from 'bun:test'

import { maskEmail, maskName } from './masking'

test('an address keeps only its first letters and the ending', () => {
  expect(maskEmail('ana.silva@example.com')).toBe('a•••@e•••.com')
  expect(maskEmail('X@mail.example.com.br')).toBe('X•••@m•••.br')
  expect(maskEmail('bob@localhost')).toBe('b•••@l•••')
})

test('anything that is not an address shows nothing of it', () => {
  for (const value of [undefined, '', 'no-at-sign', '@example.com', 'ana@']) {
    expect(maskEmail(value)).toBe('•••')
  }
})

test('a name becomes its first and last initials', () => {
  expect(maskName('Ana Maria Silva')).toBe('A. S.')
  expect(maskName('  bruno ')).toBe('B.')
  expect(maskName('élio côrtes')).toBe('É. C.')
  expect(maskName(undefined)).toBe('')
  expect(maskName('   ')).toBe('')
})
