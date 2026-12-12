import { describe, expect, test } from 'bun:test'

import { adoptRequestLanguage, languageToAdopt } from './language-adopt'

describe('languageToAdopt', () => {
  test('an account on the signup default takes the app language it sends', () => {
    expect(languageToAdopt('en-US', { acceptLanguage: 'pt-BR,pt;q=0.9,en;q=0.8' })).toBe('pt-BR')
    expect(languageToAdopt('en-US', { atlasLocale: 'es-MX' })).toBe('es')
  })

  test('the app locale wins over Accept-Language', () => {
    expect(languageToAdopt('en-US', { atlasLocale: 'es', acceptLanguage: 'pt-BR' })).toBe('es')
  })

  test('English or unknown locales change nothing', () => {
    expect(languageToAdopt('en-US', { acceptLanguage: 'en-GB' })).toBeNull()
    expect(languageToAdopt('en-US', { acceptLanguage: 'xx' })).toBeNull()
    expect(languageToAdopt('en-US', {})).toBeNull()
  })

  test('a language the person picked is never overwritten', () => {
    expect(languageToAdopt('en', { acceptLanguage: 'pt-BR' })).toBeNull()
    expect(languageToAdopt('ja', { acceptLanguage: 'pt-BR' })).toBeNull()
  })

  test('a malformed user id is left alone without a database', async () => {
    expect(
      await adoptRequestLanguage({ id: 'x', language: 'en-US' }, { acceptLanguage: 'pt' }, true),
    ).toBeNull()
  })

  test('a CLI token or agent run never saves a language', async () => {
    const valid = { id: '0123456789abcdef01234567', language: 'en-US' }

    expect(await adoptRequestLanguage(valid, { acceptLanguage: 'pt-BR' }, false)).toBeNull()
  })
})
