import { expect, spyOn, test } from 'bun:test'

import * as outbound from '@/lib/net/safe-outbound'

import {
  RING_CHECKS,
  RINGS_PER_HOUR,
  bellKey,
  bellSealer,
  bellUrl,
  bellView,
  nextStep,
  ring,
} from './bell'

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

const cursorPath = '/automations/webhook/12345678-1234-4234-8234-123456789abc'
const cursorUrl = `https://api2.cursor.sh${cursorPath}`

test('accepts the generated automation address and its copied auth header', () => {
  const value = 'A1b2'.repeat(17)

  expect(bellKey(`Authorization: Bearer ${value}`)).toBe(value)
  expect(bellUrl(cursorUrl)).toBe(cursorUrl)
})

test('does not allow alternate automation hosts, paths or URL components', () => {
  for (const refused of [
    `https://cursor.sh${cursorPath}`,
    `https://api.cursor.sh${cursorPath}`,
    `https://hooks.api2.cursor.sh${cursorPath}`,
    `https://api2.cursor.sh.example.com${cursorPath}`,
    `http://api2.cursor.sh${cursorPath}`,
    `https://api2.cursor.sh:443${cursorPath}`,
    `https://api2.cursor.sh:8443${cursorPath}`,
    `https://user:pass@api2.cursor.sh${cursorPath}`,
    `https://@api2.cursor.sh${cursorPath}`,
    `https://api2.cursor.sh/ignored/..${cursorPath}`,
    'https://api2.cursor.sh/',
    'https://api2.cursor.sh/automations/webhook/not-a-uuid',
    `${cursorUrl}/`,
    `${cursorUrl}?extra=1`,
    `${cursorUrl}#`,
  ])
    expect(bellUrl(refused)).toBeUndefined()
})

test('sends only the automation notice with bearer auth and treats 200 as accepted', async () => {
  const secret = 'A1b2'.repeat(17)
  const open = spyOn(bellSealer, 'open').mockReturnValue(secret)
  const fetch = spyOn(outbound, 'pinnedFetch')
    .mockResolvedValueOnce(Response.json({ backgroundComposerId: 'fixture-agent' }))
    .mockResolvedValueOnce(new Response(null, { status: 401 }))

  try {
    expect(await ring({ url: cursorUrl, key }, 2)).toEqual({ ok: true })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]!

    expect(url).toBe(cursorUrl)
    expect(init?.method).toBe('POST')
    const headers = new Headers(init?.headers)

    expect(headers.get('authorization')).toBe(`Bearer ${secret}`)
    expect(headers.get('content-type')).toBe('application/json')
    expect(JSON.parse(String(init?.body))).toEqual({
      event: 'mexerica.message_waiting',
      waiting: 2,
    })
    expect(await ring({ url: cursorUrl, key }, 2)).toEqual({ ok: false, failed: 'rejected' })
  } finally {
    fetch.mockRestore()
    open.mockRestore()
  }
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

test('retries while an attempted request is pending; only a new set starts over', () => {
  const bell: Bell = { url: 'https://grok.com/r', key }

  const attempted = { ...bell, notifiedAt: now, lastAttemptIds: ['old'] }

  expect(nextStep(bell, [], now)).toBe('settle')
  expect(nextStep(bell, ['old'], now)).toBe('ring')
  expect(nextStep({ ...attempted, attempts: 1 }, ['old'], minutes(3))).toBe('ring')
  expect(nextStep({ ...attempted, attempts: RING_CHECKS.length }, ['old', 'new'], minutes(9))).toBe(
    'missed',
  )
  expect(nextStep({ ...attempted, attempts: 3 }, ['new'], minutes(3))).toBe('again')
  expect(nextStep({ ...attempted, attempts: 1 }, [], minutes(3))).toBe('settle')
  expect(nextStep({ ...bell, test: true }, [], now)).toBe('ring')
  expect(
    nextStep({ ...attempted, hour: { start: minutes(-10), count: RINGS_PER_HOUR } }, ['new'], now),
  ).toBe('later')
  expect(
    nextStep({ ...bell, hour: { start: minutes(-61), count: RINGS_PER_HOUR } }, ['old'], now),
  ).toBe('ring')
  expect(RING_CHECKS.reduce((sum, n) => sum + n, 0)).toBeLessThan(30)
})
