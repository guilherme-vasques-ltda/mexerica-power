import { describe, expect, test } from 'bun:test'

import {
  clearLegalDocumentCache,
  fetchLegalDocument,
  legalDocumentUrl,
  parseLegalHtml,
  resolveLegalLang,
} from './documents'
import {
  buildLegalConsentStatus,
  LEGAL_CONSENT_VERSION,
  LEGAL_PRIVACY_VERSION,
  LEGAL_TERMS_VERSION,
  shownLegalConsentVersion,
} from './store'

describe('legal-consent store helpers', () => {
  test('reports both documents pending before acceptance', () => {
    const status = buildLegalConsentStatus(undefined)

    expect(status.version).toBe(LEGAL_CONSENT_VERSION)
    expect(status.allAccepted).toBe(false)
    expect(status.terms).toEqual({
      requiredVersion: LEGAL_TERMS_VERSION,
      version: null,
      accepted: false,
      acceptedAt: null,
      updatedAt: null,
    })
    expect(status.privacy).toEqual({
      requiredVersion: LEGAL_PRIVACY_VERSION,
      version: null,
      accepted: false,
      acceptedAt: null,
      updatedAt: null,
    })
  })

  test('requires both documents at the current version for allAccepted', () => {
    const at = new Date('2026-12-20T15:40:00.000Z')
    const partial = buildLegalConsentStatus({
      terms: { version: LEGAL_TERMS_VERSION, accepted: true, acceptedAt: at, updatedAt: at },
    })

    expect(partial.terms.accepted).toBe(true)
    expect(partial.terms.acceptedAt).toBe(at.toISOString())
    expect(partial.privacy.accepted).toBe(false)
    expect(partial.allAccepted).toBe(false)

    const outdated = buildLegalConsentStatus({
      terms: { version: '2025-01-01', accepted: true, acceptedAt: at, updatedAt: at },
      privacy: { version: LEGAL_PRIVACY_VERSION, accepted: true, acceptedAt: at, updatedAt: at },
    })

    expect(outdated.terms.accepted).toBe(false)
    expect(outdated.terms.version).toBe('2025-01-01')
    expect(outdated.privacy.accepted).toBe(true)
    expect(outdated.allAccepted).toBe(false)

    const complete = buildLegalConsentStatus({
      terms: { version: LEGAL_TERMS_VERSION, accepted: true, acceptedAt: at, updatedAt: at },
      privacy: { version: LEGAL_PRIVACY_VERSION, accepted: true, acceptedAt: at, updatedAt: at },
    })

    expect(complete.allAccepted).toBe(true)
    expect(complete.terms.acceptedAt).toBe(at.toISOString())
    expect(complete.privacy.acceptedAt).toBe(at.toISOString())
  })

  test('validates known header version', () => {
    expect(shownLegalConsentVersion(LEGAL_CONSENT_VERSION)).toBe(LEGAL_CONSENT_VERSION)
    expect(shownLegalConsentVersion('1999-01-01')).toBeUndefined()
    expect(shownLegalConsentVersion(undefined)).toBeUndefined()
  })
})

describe('legal-consent documents', () => {
  test('maps language codes to official fixed-origin URLs', () => {
    expect(resolveLegalLang('pt-BR')).toBe('pt')
    expect(resolveLegalLang('es-AR')).toBe('es')
    expect(resolveLegalLang('fr')).toBe('en')
    expect(legalDocumentUrl('terms', 'pt-BR')).toBe('https://www.mexerica.app/termos/')
    expect(legalDocumentUrl('privacy', 'pt-BR')).toBe('https://www.mexerica.app/privacidade/')
    expect(legalDocumentUrl('terms', 'en')).toBe('https://www.mexerica.app/terms/')
    expect(legalDocumentUrl('privacy', 'es')).toBe('https://www.mexerica.app/es/privacy/')
  })

  test('parses published HTML into sections without inventing text', () => {
    const html = `
      <html><body><main>
        <h1>Termos de Uso</h1>
        <p>Última atualização: 19 de dezembro de 2026</p>
        <p>Estes termos se aplicam ao site e aos apps.</p>
        <h2>O site e o app</h2>
        <p>O app é gratuito &amp; open source.</p>
      </main></body></html>
    `
    const parsed = parseLegalHtml(html, 'terms', 'pt', 'https://www.mexerica.app/termos/')

    expect(parsed.title).toBe('Termos de Uso')
    expect(parsed.updatedLabel).toBe('Última atualização: 19 de dezembro de 2026')
    expect(parsed.unavailable).toBeUndefined()
    expect(parsed.sections).toEqual([
      { paragraphs: ['Estes termos se aplicam ao site e aos apps.'] },
      { heading: 'O site e o app', paragraphs: ['O app é gratuito & open source.'] },
    ])
  })

  test('rejects cross-origin redirects and falls back to unavailable without inventing clauses', async () => {
    clearLegalDocumentCache()
    const crossOriginFetch = (() =>
      Promise.resolve(
        new Response(null, {
          status: 302,
          headers: { location: 'https://evil.example/terms' },
        }),
      )) as unknown as typeof fetch

    const doc = await fetchLegalDocument('terms', 'pt-BR', crossOriginFetch)

    expect(doc.unavailable).toBe(true)
    expect(doc.sections).toEqual([])
    expect(doc.url).toBe('https://www.mexerica.app/termos/')
  })
})
