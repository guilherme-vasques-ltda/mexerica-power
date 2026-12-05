import { describe, expect, test } from 'bun:test'

import { hasPublicEmailDomain, isPublicEmailDomain } from '@/lib/email-domains'

const BLOCKED_BY_FIRST_VERSION = [
  'bol.com.br',
  'uol.com.br',
  'terra.com.br',
  'ig.com.br',
  'globo.com',
  'globomail.com',
  'r7.com',
  'zipmail.com.br',
  'oi.com.br',
  'yahoo.com.br',
  'hotmail.com.br',
  'outlook.com.br',
  'live.com.br',
  'gmail.com.br',
  'msn.com.br',
  'hotmail.co.uk',
  'hotmail.fr',
  'hotmail.de',
  'hotmail.it',
  'hotmail.es',
  'live.co.uk',
  'live.fr',
  'live.de',
  'live.it',
  'live.nl',
  'outlook.fr',
  'outlook.de',
  'outlook.es',
  'outlook.it',
  'outlook.pt',
  'outlook.jp',
  'outlook.co.uk',
  'yahoo.co.uk',
  'yahoo.fr',
  'yahoo.de',
  'yahoo.es',
  'yahoo.it',
  'yahoo.ca',
  'yahoo.com.mx',
  'yahoo.com.ar',
  'yahoo.in',
  'ymail.com',
  'rocketmail.com',
  'icloud.com.br',
  'proton.com',
  'tempmail.com',
  'temp-mail.org',
  'tememail.com',
  'tempail.com',
  'guerrillamail.com',
  '10minutemail.com',
]

describe('public email domains', () => {
  test('keeps blocking everything the first version blocked', () => {
    for (const domain of BLOCKED_BY_FIRST_VERSION) expect(isPublicEmailDomain(domain)).toBe(true)
  })

  test('blocks a provider brand under any country code', () => {
    for (const domain of ['gmx.io', 'live.net.de', 'yahoo.co.xx', 'hotmail.com.zz'])
      expect(isPublicEmailDomain(domain)).toBe(true)
  })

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
    expect(isPublicEmailDomain('msn.acme.com.br')).toBe(false)
  })

  test.each(['tuta.com', 'tutamail.com', 'mailbox.org', 'sapo.pt'])(
    'blocks the privacy or regional provider %s',
    (domain) => expect(isPublicEmailDomain(domain)).toBe(true),
  )

  test.each(['engineer.com', 'consultant.com', 'myfastmail.com'])(
    'blocks the free alias domain %s',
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
