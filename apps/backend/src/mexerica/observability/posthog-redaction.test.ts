// Every shape an error can take on its way to Error Tracking leaves the server
// without the credential text it carried, and nothing leaves when it is not set up.
import { afterAll, beforeEach, expect, spyOn, test } from 'bun:test'
import { PostHog } from 'posthog-node'

import { config } from '@/config'
import { captureException } from '@/lib/posthog'

const sent: unknown[] = []
const apiKey = config.posthog.apiKey
const spy = spyOn(PostHog.prototype, 'captureException').mockImplementation((error) => {
  sent.push(error)
})

beforeEach(() => {
  sent.length = 0
  config.posthog.apiKey = 'phc_test'
})

afterAll(() => {
  config.posthog.apiKey = apiKey
  spy.mockRestore()
})

// Synthetic marker built at runtime: key-shaped, fake, and easy to look for.
const MARKER = 'FAKEMARKER'
const ALNUM = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
const body = Array.from(
  { length: 48 },
  (_, i) => ALNUM[(i * 7 + ((i * i) % 11)) % ALNUM.length],
).join('')
const fakeKey = `sk-${MARKER}${body}`

/** Every string reachable from what was sent, own properties included, cycles visited once. */
function sentText(): string {
  expect(sent).toHaveLength(1)
  const seen = new Set<unknown>()
  const parts: string[] = []
  const walk = (value: unknown): void => {
    if (typeof value === 'string') {
      parts.push(value)

      return
    }
    if (typeof value !== 'object' || value === null || seen.has(value)) return
    seen.add(value)
    for (const name of Object.getOwnPropertyNames(value)) {
      walk((value as Record<string, unknown>)[name])
    }
  }

  walk(sent[0])

  return parts.join('\n')
}

test('a key in the message, stack and nested causes never reaches Error Tracking', () => {
  const root = new Error(`provider said ${fakeKey}`)

  captureException(new Error(`outer ${fakeKey}`, { cause: new Error('mid', { cause: root }) }), {
    source: 'http.request',
  })

  const text = sentText()

  expect(text).not.toContain(MARKER)
  expect(text).toContain('[REDACTED:')
})

test('the inner errors of an AggregateError never reach Error Tracking raw', () => {
  const error = new AggregateError(
    [new Error(`first ${fakeKey}`), `second ${fakeKey}`],
    `all failed ${fakeKey}`,
  )

  captureException(error, { source: 'http.request' })
  expect(sentText()).not.toContain(MARKER)
})

test('an extra property set on the error never reaches Error Tracking', () => {
  const error = Object.assign(new Error('request failed'), {
    response: { body: `echo ${fakeKey}` },
    token: fakeKey,
  })

  captureException(error, { source: 'http.request' })

  const text = sentText()

  expect(text).not.toContain(MARKER)
  expect(text).toContain('request failed')
})

test('a key placed in the error type never reaches Error Tracking, and common types keep their name', () => {
  const inner = new Error('inner')

  inner.name = `ProviderError ${fakeKey}`
  const outer = new TypeError('outer', { cause: inner })

  captureException(outer, { source: 'http.request' })
  expect(sentText()).not.toContain(MARKER)
  const copy = sent[0] as Error & { cause: Error }

  expect(copy.name).toBe('TypeError')
  expect(copy.cause.name).toStartWith('ProviderError ')
})

test('a thrown string reaches Error Tracking masked', () => {
  captureException(`plain throw ${fakeKey}`, { source: 'http.request' })

  const text = sentText()

  expect(text).not.toContain(MARKER)
  expect(text).toContain('plain throw')
})

test('a thrown object that is not an Error reaches Error Tracking masked', () => {
  captureException(
    { message: `object throw ${fakeKey}`, nested: { detail: fakeKey } },
    {
      source: 'http.request',
    },
  )
  expect(sentText()).not.toContain(MARKER)
})

test('a thrown object with a cycle is sent once, masked, without throwing', () => {
  const thrown: Record<string, unknown> = { detail: `cyclic ${fakeKey}` }

  thrown.self = thrown
  expect(() => captureException(thrown, { source: 'http.request' })).not.toThrow()
  expect(sentText()).not.toContain(MARKER)
})

test('nothing is sent when Error Tracking is not configured', () => {
  config.posthog.apiKey = ''
  captureException(new Error(`not configured ${fakeKey}`), { source: 'http.request' })
  captureException(`not configured ${fakeKey}`, { source: 'http.request' })
  expect(sent).toHaveLength(0)
})
