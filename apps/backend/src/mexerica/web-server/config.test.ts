import { afterEach, describe, expect, test } from 'bun:test'

import { webConfig, webServerConfig } from '@/config/web'

const before = { ...process.env }
const long = 'x'.repeat(32)

afterEach(() => {
  process.env = { ...before }
})

const server = {
  MEXERICA_WEB_ORIGIN: 'https://web.example.test',
  MEXERICA_WEB_API_URL: 'http://api:3000',
  MEXERICA_WEB_REDIS_URL: 'redis://redis:6379',
  MEXERICA_WEB_SECRET: long,
  MEXERICA_WEB_IP_KEY: long,
}

describe('the keys of the web client', () => {
  test('nothing is asked of an installation without them', () => {
    delete process.env.MEXERICA_WEB_IP_KEY
    delete process.env.MEXERICA_WEB

    expect(webConfig()).toEqual({ enabled: false, origin: undefined, ipKey: undefined })
  })

  test.each(['MEXERICA_WEB_IP_KEY', 'MEXERICA_WEB_SECRET'])('refuses a short %s', (name) => {
    Object.assign(process.env, server, { [name]: 'x'.repeat(31) })

    expect(webServerConfig).toThrow(`${name} needs at least 32 characters`)
  })

  test('stops the API too at a short signing key', () => {
    process.env.MEXERICA_WEB_IP_KEY = 'short'

    expect(webConfig).toThrow('at least 32 characters')
  })

  test('takes both at 32 characters', () => {
    Object.assign(process.env, server)

    expect(webServerConfig().ipKey).toBe(long)
  })
})
