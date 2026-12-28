import { describe, expect, test } from 'bun:test'

import {
  ERROR_COPY,
  SUPPORTED_LANGUAGES,
  isRtlLanguage,
  languageFromAcceptLanguage,
  localizedErrorMessage,
  withoutEnvNames,
  normalizeLanguage,
  resolveLanguage,
} from './error-copy'

describe('normalizeLanguage', () => {
  test('maps tags to the shipped languages', () => {
    expect(normalizeLanguage('pt-BR')).toBe('pt-BR')
    expect(normalizeLanguage('pt-PT')).toBe('pt-PT')
    expect(normalizeLanguage('pt')).toBe('pt-BR')
    expect(normalizeLanguage('es-ES')).toBe('es')
    expect(normalizeLanguage('es-AR')).toBe('es-AR')
    expect(normalizeLanguage('es-ar')).toBe('es-AR')
    expect(normalizeLanguage('en-US')).toBe('en')
    expect(normalizeLanguage('fr-CA')).toBe('fr')
    expect(normalizeLanguage('it-IT')).toBe('it')
    expect(normalizeLanguage('de-DE')).toBe('de')
    expect(normalizeLanguage('pl-PL')).toBe('pl')
    expect(normalizeLanguage('ru-RU')).toBe('ru')
    expect(normalizeLanguage('uk-UA')).toBe('uk')
    expect(normalizeLanguage('hi-IN')).toBe('hi')
    expect(normalizeLanguage('bn-BD')).toBe('bn')
    expect(normalizeLanguage('ur-PK')).toBe('ur')
    expect(normalizeLanguage('gn-PY')).toBe('gn')
    expect(normalizeLanguage('zh-CN')).toBe('zh-Hans')
    expect(normalizeLanguage('zh-TW')).toBe('zh-Hant')
    expect(normalizeLanguage('zh-HK')).toBe('zh-Hant')
    expect(normalizeLanguage('in-ID')).toBe('id')
    expect(normalizeLanguage('pt_PT.UTF-8')).toBe('pt-PT')
    expect(normalizeLanguage('es_AR.UTF-8')).toBe('es-AR')
    expect(normalizeLanguage('zh_TW.UTF-8')).toBe('zh-Hant')
    expect(normalizeLanguage('de.UTF-8')).toBe('de')
    expect(normalizeLanguage('ur.UTF-8')).toBe('ur')
    expect(normalizeLanguage('pt-Latn-PT')).toBe('pt-PT')
    expect(normalizeLanguage('es-Latn-AR')).toBe('es-AR')
    expect(normalizeLanguage('xx-XX')).toBeNull()
    expect(normalizeLanguage('')).toBeNull()
    expect(normalizeLanguage(null)).toBeNull()
  })
})

describe('isRtlLanguage', () => {
  test('identifies Urdu as RTL and other shipped languages as LTR', () => {
    expect(isRtlLanguage('ur')).toBe(true)
    expect(isRtlLanguage('ur-PK')).toBe(true)
    expect(isRtlLanguage('UR_IN')).toBe(true)
    expect(isRtlLanguage('en')).toBe(false)
    expect(isRtlLanguage('pt-BR')).toBe(false)
    expect(isRtlLanguage('pt-PT')).toBe(false)
    expect(isRtlLanguage('es-AR')).toBe(false)
    expect(isRtlLanguage('gn')).toBe(false)
    expect(isRtlLanguage(null)).toBe(false)
  })
})

describe('languageFromAcceptLanguage', () => {
  test('honours weights and falls through unsupported tags', () => {
    expect(languageFromAcceptLanguage('fr-CA,fr;q=0.9,en;q=0.8')).toBe('fr')
    expect(languageFromAcceptLanguage('pt-PT,pt;q=0.8,en;q=0.5')).toBe('pt-PT')
    expect(languageFromAcceptLanguage('es-AR,es;q=0.8')).toBe('es-AR')
    expect(languageFromAcceptLanguage('xx-XX,en;q=0.5')).toBe('en')
    expect(languageFromAcceptLanguage('de-DE,en;q=0.5')).toBe('de')
    expect(languageFromAcceptLanguage('en;q=0,pt-BR;q=0.5')).toBe('pt-BR')
    expect(languageFromAcceptLanguage('xx-XX')).toBeNull()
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
    expect(resolveLanguage({ acceptLanguage: 'ur-PK' })).toBe('ur')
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
    expect(
      localizedErrorMessage('invalid_credentials', 'Incorrect email or password', 'pt-PT'),
    ).toBe('E-mail ou palavra-passe incorretos.')
    expect(
      localizedErrorMessage('invalid_credentials', 'Incorrect email or password', 'es-AR'),
    ).toBe('Correo o contraseña incorrectos.')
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

  test('tells an app left open how to reach the terms, in every language', () => {
    const original =
      'Review and accept the current Terms of Service and Privacy Policy before continuing'

    expect(localizedErrorMessage('legal_consent_required', original, 'pt-BR')).toBe(
      'Encerre o Mexerica por completo e abra de novo para ler e aceitar os Termos de Uso e a Política de Privacidade. Só fechar a janela não basta.',
    )
    for (const language of SUPPORTED_LANGUAGES) {
      const message = localizedErrorMessage('legal_consent_required', original, language)

      expect(message).not.toBe(original)
      expect(message).toContain('Mexerica')
    }
  })

  test('keeps the required-roles detail when translating forbidden', () => {
    expect(
      localizedErrorMessage('forbidden', 'Requires one of: ADMINISTRATOR, EDITOR', 'pt-BR'),
    ).toBe('Requer uma destas funções: ADMINISTRATOR, EDITOR.')
    for (const language of SUPPORTED_LANGUAGES) {
      expect(
        localizedErrorMessage('forbidden', 'Requires one of: ADMINISTRATOR, EDITOR', language),
      ).toContain('ADMINISTRATOR, EDITOR')
    }
  })

  test('every catalogued code has copy in every shipped language', () => {
    for (const entry of Object.values(ERROR_COPY)) {
      for (const language of SUPPORTED_LANGUAGES) {
        expect(entry[language]?.length).toBeGreaterThan(0)
      }
    }
    expect(SUPPORTED_LANGUAGES).toHaveLength(21)
  })

  test('distinguishes a GitHub outage and a team Google client that needs attention', () => {
    for (const language of SUPPORTED_LANGUAGES) {
      expect(localizedErrorMessage('github_unavailable', '503', language)).toContain('GitHub')
      for (const code of ['credential_key_mismatch', 'credential_envelope_unsupported']) {
        const message = localizedErrorMessage(code, 'Google OAuth client secret', language)

        expect(message).toContain('Google')
        expect(message).not.toContain('secret')
        expect(localizedErrorMessage(code, 'other credentials', language)).toBe('other credentials')
      }
    }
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
