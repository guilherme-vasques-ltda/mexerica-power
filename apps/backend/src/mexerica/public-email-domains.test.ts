import { describe, expect, test } from 'bun:test'

import { hasPublicEmailDomain, isPublicEmailDomain } from '@/lib/email-domains'

describe('public email domains', () => {
  test.each(['gmail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com'])(
    'blocks the named provider %s',
    (domain) => expect(isPublicEmailDomain(domain)).toBe(true),
  )

  test.each([
    'bol.com.br',
    'uol.com.br',
    'yahoo.com.br',
    'hotmail.com.br',
    'hotmail.co.uk',
    'outlook.fr',
  ])('blocks the Brazilian or regional provider %s', (domain) =>
    expect(isPublicEmailDomain(domain)).toBe(true),
  )

  test.each(['mailinator.com', 'tememail.com'])('blocks the disposable domain %s', (domain) =>
    expect(isPublicEmailDomain(domain)).toBe(true),
  )

  test.each(['gmx.de', 'web.de', 'yahoo.com.au', 'hotmail.nl', 'outlook.sa', 'live.com.mx'])(
    'blocks the country variant %s',
    (domain) => expect(isPublicEmailDomain(domain)).toBe(true),
  )

  test('does not block company domains that only contain a brand word', () => {
    expect(isPublicEmailDomain('live.acme.com')).toBe(false)
    expect(isPublicEmailDomain('outlookpartners.com')).toBe(false)
    expect(isPublicEmailDomain('yahoo-fan.com.br')).toBe(false)
    expect(isPublicEmailDomain('livestream.com')).toBe(false)
    expect(isPublicEmailDomain('gmxcorp.com.br')).toBe(false)
    expect(isPublicEmailDomain('live.org')).toBe(false)
    expect(isPublicEmailDomain('live.net.de')).toBe(false)
    expect(isPublicEmailDomain('live.or.co')).toBe(false)
    expect(isPublicEmailDomain('proton.com')).toBe(false)
    expect(isPublicEmailDomain('icloud.com.br')).toBe(false)
    expect(isPublicEmailDomain('gmx.io')).toBe(false)
    expect(isPublicEmailDomain('msn.acme.com.br')).toBe(false)
  })

  test.each(['tuta.com', 'tutamail.com', 'mailbox.org', 'sapo.pt'])(
    'blocks the privacy or regional provider %s',
    (domain) => expect(isPublicEmailDomain(domain)).toBe(true),
  )

  test('blocks when an earlier label is also a brand word', () => {
    expect(isPublicEmailDomain('mail.live.yahoo.com.au')).toBe(true)
    expect(isPublicEmailDomain('msn.gmx.de')).toBe(true)
  })

  test('blocks a subdomain of a public provider', () => {
    expect(isPublicEmailDomain('mail.gmail.com')).toBe(true)
    expect(hasPublicEmailDomain('ana@eu.hotmail.com.br')).toBe(true)
  })

  test('allows a company domain, including one that merely contains a provider name', () => {
    expect(isPublicEmailDomain('acme.com.br')).toBe(false)
    expect(isPublicEmailDomain('notgmail.com')).toBe(false)
    expect(hasPublicEmailDomain('ana@empresa.com.br')).toBe(false)
  })
})
