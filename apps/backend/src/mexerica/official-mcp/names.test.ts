import { describe, expect, test } from 'bun:test'

import { freeName } from './names'

describe('official MCP account names', () => {
  test('the first account keeps the wanted name', () => {
    expect(freeName('Titanos', [])).toBe('Titanos')
  })

  test('a repeated name is numbered from 2, skipping numbers in use', () => {
    expect(freeName('Titanos', ['Titanos'])).toBe('Titanos 2')
    expect(freeName('Titanos', ['titanos', 'Titanos 2'])).toBe('Titanos 3')
    expect(freeName('Loja Sul', ['Loja sul', 'Titanos'])).toBe('Loja Sul 2')
  })

  test('a free name is kept as written', () => {
    expect(freeName('Loja Norte', ['Titanos', 'Loja Sul'])).toBe('Loja Norte')
  })
})
