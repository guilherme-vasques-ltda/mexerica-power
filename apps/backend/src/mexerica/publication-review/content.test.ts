import { expect, test } from 'bun:test'

import { offensiveProfileName } from './names'

test('clear insults are detected across case, accents, separators and character width', () => {
  for (const value of [
    'FÓDA-SE',
    'filho__da—puta',
    'HÍJA.DE.PUTA',
    'ＧＩＬＩＰＯＬＬＡＳ',
    'fuck-you',
    'mother\u200dfucker',
  ])
    expect(offensiveProfileName(value)).toBe(true)
})

test('name filtering does not match fragments or ambiguous surnames', () => {
  for (const value of [
    'Ana da Silva',
    'Dick',
    'Scunthorpe',
    'Cox',
    'Cassiano',
    'Puto',
    'João Pinto',
    'Van der Putt',
    'Dickinson',
    'Matsushita',
    'Bastard',
  ])
    expect(offensiveProfileName(value)).toBe(false)
})
