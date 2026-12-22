import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'

import { callerOverLimit } from './limits'

test('an IPv6 network counts as one caller, and IPv4 addresses count apart', async () => {
  const source = config.clientIpSource
  const app = new Hono()

  app.get('/', async (c) => c.json(await callerOverLimit(c, `test-${process.pid}`, 2, 60)))
  const over = async (ip: string) =>
    (await app.request('/', { headers: { 'CF-Connecting-IP': ip } })).json()

  config.clientIpSource = { kind: 'cloudflare' }
  try {
    expect(await over('2001:db8:1:1::1')).toBe(false)
    expect(await over('2001:db8:1:1::2')).toBe(false)
    expect(await over('2001:db8:1:1:ffff::3')).toBe(true)
    expect(await over('2001:db8:1:2::1')).toBe(false)
    expect(await over('203.0.113.1')).toBe(false)
    expect(await over('203.0.113.1')).toBe(false)
    expect(await over('203.0.113.2')).toBe(false)
  } finally {
    config.clientIpSource = source
  }
})
