import { describe, expect, test } from 'bun:test'

import {
  ERROR_COPY,
  LOCALIZED_ERROR_CODES,
  SUPPORTED_LANGUAGES,
  languageFromAcceptLanguage,
  localizedErrorMessage,
  withoutEnvNames,
  normalizeLanguage,
  resolveLanguage,
} from './error-copy'

describe('normalizeLanguage', () => {
  test('maps tags to the shipped languages', () => {
    expect(normalizeLanguage('pt-BR')).toBe('pt-BR')
    expect(normalizeLanguage('pt-PT')).toBe('pt-BR')
    expect(normalizeLanguage('es-ES')).toBe('es')
    expect(normalizeLanguage('en-US')).toBe('en')
    expect(normalizeLanguage('zh-CN')).toBe('zh-Hans')
    expect(normalizeLanguage('zh-TW')).toBe('zh-Hant')
    expect(normalizeLanguage('zh-HK')).toBe('zh-Hant')
    expect(normalizeLanguage('in-ID')).toBe('id')
    expect(normalizeLanguage('de-DE')).toBeNull()
    expect(normalizeLanguage('')).toBeNull()
    expect(normalizeLanguage(null)).toBeNull()
  })
})

describe('languageFromAcceptLanguage', () => {
  test('honours weights and falls through unsupported tags', () => {
    expect(languageFromAcceptLanguage('fr-CA,fr;q=0.9,en;q=0.8')).toBe('fr')
    expect(languageFromAcceptLanguage('de-DE,en;q=0.5')).toBe('en')
    expect(languageFromAcceptLanguage('en;q=0,pt-BR;q=0.5')).toBe('pt-BR')
    expect(languageFromAcceptLanguage('de-DE')).toBeNull()
    expect(languageFromAcceptLanguage(undefined)).toBeNull()
  })
})

describe('resolveLanguage', () => {
  test('the saved account language wins over the request headers', () => {
    expect(
      resolveLanguage({
        accountLanguage: 'es-ES',
        atlasLocale: 'fr',
        acceptLanguage: 'pt-BR',
      }),
    ).toBe('es')
    expect(resolveLanguage({ acceptLanguage: 'ja-JP' })).toBe('ja')
    expect(resolveLanguage({})).toBe('en')
  })
})

describe('localizedErrorMessage', () => {
  test('translates the login errors people see most (pt-BR reviewed)', () => {
    expect(
      localizedErrorMessage('invalid_credentials', 'Incorrect email or password', 'pt-BR'),
    ).toBe('E-mail ou senha incorretos.')
    expect(localizedErrorMessage('otp_invalid', 'Incorrect or expired code', 'pt-BR')).toBe(
      'Código incorreto ou expirado.',
    )
    expect(
      localizedErrorMessage(
        'invalid_connection_name',
        'Enter a name of 1 to 64 characters',
        'pt-BR',
      ),
    ).toBe('Escolha um nome de 1 a 64 caracteres.')
    expect(localizedErrorMessage('invalid_credentials', 'Incorrect email or password', 'en')).toBe(
      'Incorrect email or password',
    )
  })

  test('leaves parametrized or unmapped messages untouched', () => {
    expect(localizedErrorMessage('invalid_credentials', 'something else', 'pt-BR')).toBe(
      'something else',
    )
    expect(localizedErrorMessage('tailscale_api_error', 'token revoked', 'pt-BR')).toBe(
      'token revoked',
    )
  })

  test('code-wide entries ignore the variant wording', () => {
    expect(
      localizedErrorMessage(
        'runtime_offline',
        'The computer did not answer. Open it, then retry.',
        'pt-BR',
      ),
    ).toBe('O computador está offline. Abra-o e tente de novo.')
  })

  test('keeps the required-roles detail when translating forbidden', () => {
    expect(
      localizedErrorMessage('forbidden', 'Requires one of: ADMINISTRATOR, EDITOR', 'pt-BR'),
    ).toBe('Requer uma destas funções: ADMINISTRATOR, EDITOR.')
  })

  test('every catalogued code has copy in every shipped language', () => {
    expect(LOCALIZED_ERROR_CODES).toEqual(Object.keys(ERROR_COPY))
    for (const entry of Object.values(ERROR_COPY)) {
      for (const language of SUPPORTED_LANGUAGES) {
        expect(entry[language]?.length).toBeGreaterThan(0)
      }
    }
    expect(SUPPORTED_LANGUAGES).toHaveLength(10)
  })
})

describe('server settings never reach the screen', () => {
  const leak = 'LINODE_BYOK_ENCRYPTION_KEY or CLOUDFLARE_BYOK_ENCRYPTION_KEY is required to store x'

  test('the key-unavailable code speaks in the app language, whatever the original text', () => {
    expect(localizedErrorMessage('credential_key_unavailable', leak, 'pt-BR')).toBe(
      'O armazenamento seguro não está disponível neste servidor. Avise quem administra.',
    )
    expect(localizedErrorMessage('credential_key_unavailable', leak, 'en')).not.toMatch(/_KEY/)
  })

  test('an uncatalogued 5xx that names a variable goes out generic, in every language', () => {
    for (const language of SUPPORTED_LANGUAGES) {
      const out = withoutEnvNames(
        503,
        'slack_not_configured',
        'SLACK_SIGNING_SECRET is not configured',
        language,
      )

      expect(out).not.toContain('SLACK_SIGNING_SECRET')
      expect(out.length).toBeGreaterThan(0)
    }
  })

  test('4xx and plain messages are left alone', () => {
    expect(withoutEnvNames(400, 'x', 'FOO_BAR is wrong', 'en')).toBe('FOO_BAR is wrong')
    expect(withoutEnvNames(503, 'x', 'A public HTTPS backend URL is required', 'en')).toBe(
      'A public HTTPS backend URL is required',
    )
  })
})
