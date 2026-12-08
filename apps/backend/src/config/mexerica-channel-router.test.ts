import { afterEach, expect, test } from 'bun:test'

import { mexericaChannelRouterConfig } from './mexerica-channel-router'

const KEYS = [
  'MEXERICA_CHANNEL_ROUTER_JEV',
  'MEXERICA_CHANNEL_ROUTER_JEV_URL',
  'MEXERICA_CHANNEL_ROUTER_USD_PER_MTOK',
]
const saved = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]))

afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

test('a zero price, which would make the daily cap hold nothing, stops the server at start', () => {
  process.env.MEXERICA_CHANNEL_ROUTER_USD_PER_MTOK = '0'
  expect(() => mexericaChannelRouterConfig()).toThrow('MEXERICA_CHANNEL_ROUTER_USD_PER_MTOK')
})

test('on only with an HTTPS AI Gateway address', () => {
  process.env.MEXERICA_CHANNEL_ROUTER_JEV = 'true'
  process.env.MEXERICA_CHANNEL_ROUTER_JEV_URL = 'https://example.com/jev'
  expect(mexericaChannelRouterConfig().enabled).toBe(false)
  process.env.MEXERICA_CHANNEL_ROUTER_JEV_URL = 'https://ai.mexerica.dev/v1/a/g/jev'
  expect(mexericaChannelRouterConfig().enabled).toBe(false)
  process.env.MEXERICA_CHANNEL_ROUTER_JEV_URL = 'https://gateway.ai.cloudflare.com/v1/a/g/jev'
  expect(mexericaChannelRouterConfig().enabled).toBe(true)
})
