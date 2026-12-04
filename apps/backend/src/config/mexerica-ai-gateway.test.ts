import { afterEach, describe, expect, test } from 'bun:test'

import { gatewayUrl, mexericaAiGatewayConfig } from './mexerica-ai-gateway'

const keys = [
  'MEXERICA_AI_GATEWAY',
  'MEXERICA_AI_GATEWAY_URL',
  'MEXERICA_AI_GATEWAY_TOKEN',
  'MEXERICA_AI_GATEWAY_ROUTES',
]
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]))

afterEach(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

describe('gatewayUrl', () => {
  test('accepts only an HTTPS AI Gateway address', () => {
    expect(gatewayUrl('https://gateway.ai.cloudflare.com/v1/acct/gw/compat/')).toBe(
      'https://gateway.ai.cloudflare.com/v1/acct/gw/compat',
    )
    for (const url of [
      undefined,
      '',
      'not a url',
      'http://gateway.ai.cloudflare.com/v1/acct/gw/compat',
      'https://gateway.ai.cloudflare.com.example.test/v1/acct/gw/compat',
      'https://example.test/v1/acct/gw/compat',
      'https://user:pass@gateway.ai.cloudflare.com/v1/acct/gw/compat',
      'https://gateway.ai.cloudflare.com:8443/v1/acct/gw/compat',
      'https://gateway.ai.cloudflare.com/v1/acct/gw/compat?next=https://example.test',
    ]) {
      expect(gatewayUrl(url)).toBeUndefined()
    }
  })
})

describe('mexericaAiGatewayConfig', () => {
  const env = (url: string) => {
    process.env.MEXERICA_AI_GATEWAY = 'true'
    process.env.MEXERICA_AI_GATEWAY_URL = url
    process.env.MEXERICA_AI_GATEWAY_TOKEN = 'token-fixture'
    process.env.MEXERICA_AI_GATEWAY_ROUTES = 'mexerica=dynamic/mexerica'
  }

  test('turns on with an AI Gateway address', () => {
    env('https://gateway.ai.cloudflare.com/v1/acct/gw/compat')
    expect(mexericaAiGatewayConfig()).toMatchObject({
      enabled: true,
      url: 'https://gateway.ai.cloudflare.com/v1/acct/gw/compat',
    })
  })

  test('stays off when the address is anywhere else', () => {
    env('http://example.test/compat')
    expect(mexericaAiGatewayConfig()).toMatchObject({ enabled: false, url: '' })
  })

  test('refuses a route name the app could not show, instead of hiding it', () => {
    env('https://gateway.ai.cloudflare.com/v1/acct/gw/compat')
    process.env.MEXERICA_AI_GATEWAY_ROUTES = 'IA rápida=dynamic/fast'
    expect(() => mexericaAiGatewayConfig()).toThrow(TypeError)
    process.env.MEXERICA_AI_GATEWAY_ROUTES = 'fast-1.5=dynamic/fast, mexerica@2=dynamic/main'
    expect(mexericaAiGatewayConfig().routes.map((r) => r.id)).toEqual(['fast-1.5', 'mexerica@2'])
  })
})
