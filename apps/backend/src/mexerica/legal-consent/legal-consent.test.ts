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
  legalConsentSupported,
} from './store'

describe('legal-consent store helpers', () => {
  test('reports both documents pending before acceptance', () => {
    const status = buildLegalConsentStatus(undefined)

    expect(status.version).toBe(LEGAL_CONSENT_VERSION)
    expect(status.terms.requiredVersion).toBe(status.version)
    expect(status.privacy.requiredVersion).toBe(status.version)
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

  test('recognizes client support without tying the client to a document version', () => {
    expect(
      legalConsentSupported((name) => (name === 'x-mexerica-legal-consent' ? '1' : undefined)),
    ).toBe(true)
    expect(legalConsentSupported(() => LEGAL_CONSENT_VERSION)).toBe(false)
    expect(legalConsentSupported((name) => (name === 'other' ? '1' : undefined))).toBe(false)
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

  test('decodes document entities once and keeps malformed entities from failing the reader', () => {
    const payload = parseLegalHtml(
      '<main><p>&amp;lt; &#x2014; &#39; &#9999999;</p></main>',
      'terms',
      'en',
      'https://www.mexerica.app/terms/',
    )

    expect(payload.sections).toEqual([{ paragraphs: ["&lt; — ' &#9999999;"] }])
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

  test('cancels an oversized response rather than offering partial legal text', async () => {
    clearLegalDocumentCache()
    let cancelled = false
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('<main><p>Official text</p>'))
        controller.enqueue(new Uint8Array(128 * 1024))
      },
      cancel() {
        cancelled = true
      },
    })
    const fetcher = (() => Promise.resolve(new Response(body))) as unknown as typeof fetch

    const doc = await fetchLegalDocument('terms', 'en', fetcher)

    expect(cancelled).toBe(true)
    expect(doc.unavailable).toBe(true)
    expect(doc.sections).toEqual([])
  })

  test('uses a single deadline for an approved same-origin redirect', async () => {
    clearLegalDocumentCache()
    const signals: (AbortSignal | null | undefined)[] = []
    const fetcher = ((_: string, init: RequestInit) => {
      signals.push(init.signal)

      return Promise.resolve(
        signals.length === 1
          ? new Response(null, { status: 302, headers: { location: '/privacy' } })
          : new Response('<main><h1>Privacy Policy</h1><p>Official text.</p></main>'),
      )
    }) as unknown as typeof fetch

    const doc = await fetchLegalDocument('privacy', 'en', fetcher)

    expect(signals).toHaveLength(2)
    expect(signals[0]).toBeInstanceOf(AbortSignal)
    expect(signals[1]).toBe(signals[0])
    expect(doc.sections).toEqual([{ paragraphs: ['Official text.'] }])
  })
})
