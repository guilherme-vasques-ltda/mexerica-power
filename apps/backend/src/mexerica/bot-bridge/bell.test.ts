import { expect, test } from 'bun:test'

import { RING_CHECKS, RINGS_PER_HOUR, bellKey, bellUrl, bellView, nextStep } from './bell'

import type { Bell } from './bell'

const key = { keyId: 'k', iv: 'i', authTag: 't', ciphertext: 'c' } as unknown as Bell['key']
const now = new Date('2026-12-19T12:00:00Z')
const minutes = (n: number) => new Date(now.getTime() + n * 60_000)

test('only an https address on Grok’s own hosts is accepted, with no login, port or fragment', () => {
  expect(bellUrl('https://grok.com/api/routines/abc/webhook')).toBe(
    'https://grok.com/api/routines/abc/webhook',
  )
  expect(bellUrl(' https://hooks.x.ai/r/abc ')).toBe('https://hooks.x.ai/r/abc')
  for (const refused of [
    'http://grok.com/r/abc',
    'https://grok.com.example.com/r',
    'https://evilgrok.com/r',
    'https://user:pass@grok.com/r',
    'https://grok.com:8443/r',
    'https://grok.com/r#x',
    'https://127.0.0.1/r',
    'file:///etc/passwd',
    'not a url',
    `https://grok.com/${'a'.repeat(2048)}`,
  ])
    expect(bellUrl(refused)).toBeUndefined()
})

test('the key is read alone or from the header line Grok offers to copy', () => {
  const value = 'gk_' + 'A1b2'.repeat(8)

  expect(bellKey(value)).toBe(value)
  expect(bellKey(`Bearer ${value}`)).toBe(value)
  expect(bellKey(`Authorization: Bearer ${value}`)).toBe(value)
  expect(bellKey('short')).toBeUndefined()
  expect(bellKey(`${value} with space`)).toBeUndefined()
  expect(bellKey(`${value}\n`)).toBe(value)
})

test('the app sees the host and the state, never the path nor the key', () => {
  const bell: Bell = { url: 'https://grok.com/r/secret-path', key }

  expect(bellView({})).toEqual({ configured: false })
  expect(bellView({ bell })).toEqual({
    configured: true,
    on: true,
    host: 'grok.com',
    state: 'idle',
  })
  expect(JSON.stringify(bellView({ bell }))).not.toContain('secret-path')
  expect(bellView({ bell: { ...bell, off: true } })).toMatchObject({ state: 'off' })
  expect(bellView({ bell: { ...bell, missedAt: now, failed: 'rejected' } })).toMatchObject({
    state: 'missed',
    failed: 'rejected',
  })
  expect(bellView({ bell: { ...bell, notifiedAt: now, dueAt: minutes(3) } })).toMatchObject({
    state: 'rung',
    notifiedAt: now.toISOString(),
  })
})

test('rings until Grok comes, then says it did not come; a newer message starts over', () => {
  const bell: Bell = { url: 'https://grok.com/r', key }

  expect(nextStep(bell, 0, undefined, now)).toBe('settle')
  expect(nextStep(bell, 1, undefined, now)).toBe('ring')
  expect(nextStep({ ...bell, attempts: 1, notifiedAt: now }, 1, undefined, minutes(3))).toBe('ring')
  expect(
    nextStep(
      { ...bell, attempts: RING_CHECKS.length, notifiedAt: now },
      1,
      minutes(-1),
      minutes(9),
    ),
  ).toBe('missed')
  expect(nextStep({ ...bell, attempts: 3, notifiedAt: now }, 1, minutes(1), minutes(3))).toBe(
    'again',
  )
  expect(nextStep({ ...bell, attempts: 1, notifiedAt: now }, 0, minutes(1), minutes(3))).toBe(
    'settle',
  )
  expect(nextStep({ ...bell, test: true }, 0, undefined, now)).toBe('ring')
  expect(
    nextStep({ ...bell, hour: { start: minutes(-10), count: RINGS_PER_HOUR } }, 1, undefined, now),
  ).toBe('later')
  expect(
    nextStep({ ...bell, hour: { start: minutes(-61), count: RINGS_PER_HOUR } }, 1, undefined, now),
  ).toBe('ring')
  expect(RING_CHECKS.reduce((sum, n) => sum + n, 0)).toBeLessThan(30)
})
