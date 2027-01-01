import { expect, test } from 'bun:test'

import { redactPath, traceQuery, traceUrl } from './trace-url'

const sample = 'fictionalValue987654321'

test.each([
  'https://example.test/teams/a/connector-oauth/',
  'https://example.test/push/live-activities/',
  'https://example.test/cloud-sale-simulator/checkout/',
  'https://example.test/mexerica-storage/objects/',
  'https://example.test/mexerica-bot-bridge/k/',
  'https://hooks.slack.com/services/abc/',
  'https://files.slack.com/upload/v1/',
  'https://api.telegram.org/bot123%3A',
  'https://discord.com/api/webhooks/123/',
  'https://example.test/auth?user_code=',
  'https://example.test/auth?state=',
  'https://example.test/auth?X-Amz-Signature=',
])('traces mask %s without changing the request', (base) => {
  const url = new URL(base + sample)
  const original = url.href

  expect(traceUrl(url)).not.toContain(sample)
  expect(url.href).toBe(original)
})

test('removes credentials, fragments, repeated parameters and nested callbacks', () => {
  const url = new URL(`https://u:${sample}@example.test/a?sig=${sample}&sig=${sample}#${sample}`)

  url.searchParams.append('next', `https://other.test/callback?code=${sample}`)
  url.searchParams.append('another', `https://other.test/x?next=https://c.test/?state=${sample}`)
  url.searchParams.append('page', '42')
  expect(traceUrl(url)).not.toContain(sample)
  expect(traceQuery(url)).toContain('page=42')
  expect(traceQuery(url)).toContain('sig=***&sig=***')
  expect(redactPath('/mexerica-storage/public/' + sample)).toBe('/mexerica-storage/public/[link]')
})
