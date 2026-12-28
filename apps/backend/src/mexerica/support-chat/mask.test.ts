import { describe, expect, test } from 'bun:test'

import { maskChatText } from './mask'

describe('support chat masks credentials without changing the Bot report rules', () => {
  test.each([
    ['minha senha é abacaxi123', 'abacaxi123'],
    ['senha: abacaxi', 'abacaxi'],
    ['A senha do wifi: abacaxi123', 'abacaxi123'],
    ['My password is pine4pple', 'pine4pple'],
    ['Mein Passwort ist ananas#1', 'ananas#1'],
  ])('hides the value in %p', (input, hidden) => {
    expect(maskChatText(input)).not.toContain(hidden)
  })

  test('keeps a sentence about a password that holds none', () => {
    for (const text of ['My password is not accepted', 'A senha é pedida toda hora'])
      expect(maskChatText(text)).toBe(text)
  })

  test('uses the common mask before applying the chat rules', () => {
    const example = 'fixture-content-only'
    const headerValue = 'example_value_for_fixture'

    expect(
      maskChatText(`clave: -----BEGIN PRIVATE KEY-----\n${example}\n-----END PRIVATE KEY-----`),
    ).not.toContain(example)
    expect(maskChatText(`senha: Bearer ${headerValue}`)).not.toContain(headerValue)
    expect(maskChatText('password: "two words"')).not.toContain('words')
    expect(maskChatText("senha: 'a b'")).toBe('senha: [•••]')
  })
})
