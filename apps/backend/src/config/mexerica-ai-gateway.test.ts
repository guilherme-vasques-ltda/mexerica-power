import { afterEach, describe, expect, test } from 'bun:test'

import {
  MEXERICA_AI_GATEWAY_URL_HOSTS,
  gatewayUrl,
  mexericaAiGatewayConfig,
} from './mexerica-ai-gateway'

const keys = [
  'MEXERICA_AI_GATEWAY',
  'MEXERICA_AI_GATEWAY_URL',
  'MEXERICA_AI_GATEWAY_TOKEN',
  'MEXERICA_AI_GATEWAY_ROUTES',
  'MEXERICA_AI_GATEWAY_IMAGE_ROUTES',
  'MEXERICA_AI_GATEWAY_ESTIMATE_USD_PER_MTOK',
  'MEXERICA_AI_GATEWAY_DAILY_TOKENS',
  'MEXERICA_AI_GATEWAY_DAILY_USD',
  'MEXERICA_AI_GATEWAY_L2_PRUNE',
  'MEXERICA_AI_GATEWAY_STABLE_PREFIX',
  'MEXERICA_AI_GATEWAY_HOSTED_TOOLS',
  'MEXERICA_AI_GATEWAY_HOSTED_TOOL_WORST_CASE_TOKENS',
  'MEXERICA_AI_GATEWAY_HOSTED_TOOL_WORST_CASE_USD',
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
      'https://ai.mexerica.dev/v1/acct/gw/compat',
    ]) {
      expect(gatewayUrl(url)).toBeUndefined()
    }
  })

  test('accepts ai.mexerica.dev and normalizes /chat/completions only when enabled', () => {
    const opts = { hosts: MEXERICA_AI_GATEWAY_URL_HOSTS, stripChatCompletions: true }

    expect(gatewayUrl('https://ai.mexerica.dev/v1/acct/gw/compat/', opts)).toBe(
      'https://ai.mexerica.dev/v1/acct/gw/compat',
    )
    expect(gatewayUrl('https://ai.mexerica.dev/v1/acct/gw/compat/chat/completions', opts)).toBe(
      'https://ai.mexerica.dev/v1/acct/gw/compat',
    )
    expect(gatewayUrl('https://ai.mexerica.dev/v1/acct/gw/compat/chat/completions/', opts)).toBe(
      'https://ai.mexerica.dev/v1/acct/gw/compat',
    )
    expect(
      gatewayUrl('https://gateway.ai.cloudflare.com/v1/acct/gw/compat/chat/completions', opts),
    ).toBe('https://gateway.ai.cloudflare.com/v1/acct/gw/compat')

    for (const url of [
      'http://ai.mexerica.dev/v1/acct/gw/compat',
      'https://sub.ai.mexerica.dev/v1/acct/gw/compat',
      'https://ai.mexerica.dev.example.test/v1/acct/gw/compat',
      'https://user:pass@ai.mexerica.dev/v1/acct/gw/compat',
      'https://ai.mexerica.dev:8443/v1/acct/gw/compat',
      'https://ai.mexerica.dev/v1/acct/gw/compat?next=https://example.test',
    ]) {
      expect(gatewayUrl(url, opts)).toBeUndefined()
    }
  })
})

describe('mexericaAiGatewayConfig', () => {
  const env = (url: string) => {
    process.env.MEXERICA_AI_GATEWAY = 'true'
    process.env.MEXERICA_AI_GATEWAY_URL = url
    process.env.MEXERICA_AI_GATEWAY_TOKEN = 'token-fixture'
    process.env.MEXERICA_AI_GATEWAY_ROUTES = 'mexerica=dynamic/mexerica'
    process.env.MEXERICA_AI_GATEWAY_ESTIMATE_USD_PER_MTOK = '0.5:2'
    delete process.env.MEXERICA_AI_GATEWAY_DAILY_TOKENS
    delete process.env.MEXERICA_AI_GATEWAY_DAILY_USD
  }

  test('turns on with an AI Gateway address', () => {
    env('https://gateway.ai.cloudflare.com/v1/acct/gw/compat')
    expect(mexericaAiGatewayConfig()).toMatchObject({
      enabled: true,
      url: 'https://gateway.ai.cloudflare.com/v1/acct/gw/compat',
    })
  })

  test('turns on with ai.mexerica.dev and normalizes /chat/completions', () => {
    env('https://ai.mexerica.dev/v1/acct/gw/compat')
    expect(mexericaAiGatewayConfig()).toMatchObject({
      enabled: true,
      url: 'https://ai.mexerica.dev/v1/acct/gw/compat',
    })
    env('https://ai.mexerica.dev/v1/acct/gw/compat/chat/completions')
    expect(mexericaAiGatewayConfig()).toMatchObject({
      enabled: true,
      url: 'https://ai.mexerica.dev/v1/acct/gw/compat',
    })
  })

  test('stays off for unauthorized subdomains or plain http on ai.mexerica.dev', () => {
    for (const url of [
      'http://ai.mexerica.dev/v1/acct/gw/compat',
      'https://sub.ai.mexerica.dev/v1/acct/gw/compat',
    ]) {
      env(url)
      expect(mexericaAiGatewayConfig()).toMatchObject({ enabled: false, url: '' })
    }
  })

  test('caps each person at 1M tokens and the server at US$ 20 a day unless set', () => {
    env('https://gateway.ai.cloudflare.com/v1/acct/gw/compat')
    expect(mexericaAiGatewayConfig()).toMatchObject({
      dailyTokensPerPerson: 1_000_000,
      maxOutputTokens: 16_384,
      dailyUsd: 20,
    })
    process.env.MEXERICA_AI_GATEWAY_DAILY_TOKENS = '250000'
    process.env.MEXERICA_AI_GATEWAY_DAILY_USD = '7.5'
    expect(mexericaAiGatewayConfig()).toMatchObject({
      dailyTokensPerPerson: 250_000,
      dailyUsd: 7.5,
    })
    process.env.MEXERICA_AI_GATEWAY_DAILY_USD = '0'
    expect(() => mexericaAiGatewayConfig()).toThrow()
  })

  test('stays off without a cost estimate, which the spending cap needs', () => {
    env('https://gateway.ai.cloudflare.com/v1/acct/gw/compat')
    delete process.env.MEXERICA_AI_GATEWAY_ESTIMATE_USD_PER_MTOK
    expect(mexericaAiGatewayConfig()).toMatchObject({ enabled: false })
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

  test('a route takes images only when the server names it', () => {
    env('https://gateway.ai.cloudflare.com/v1/acct/gw/compat')
    process.env.MEXERICA_AI_GATEWAY_ROUTES = 'fast=dynamic/fast, mexerica=dynamic/main'
    expect(mexericaAiGatewayConfig().routes.some(({ images }) => images)).toBe(false)
    process.env.MEXERICA_AI_GATEWAY_IMAGE_ROUTES = 'mexerica, other'
    expect(mexericaAiGatewayConfig()).toMatchObject({
      imageTokens: 10_000,
      routes: [
        { id: 'fast', route: 'dynamic/fast' },
        { id: 'mexerica', route: 'dynamic/main', images: true },
      ],
    })
  })

  test('hosted tools default off with no worst case, and the flag holds only with a USD worst case', () => {
    env('https://gateway.ai.cloudflare.com/v1/acct/gw/compat')
    expect(mexericaAiGatewayConfig()).toMatchObject({
      hostedTools: false,
      hostedToolWorstCaseTokens: 0,
      hostedToolWorstCaseUsd: 0,
    })
    // The flag on its own reserves no USD for a hosted tool, so it does not hold.
    process.env.MEXERICA_AI_GATEWAY_HOSTED_TOOLS = 'true'
    process.env.MEXERICA_AI_GATEWAY_HOSTED_TOOL_WORST_CASE_TOKENS = '250000'
    expect(mexericaAiGatewayConfig()).toMatchObject({
      hostedTools: false,
      hostedToolWorstCaseTokens: 250000,
      hostedToolWorstCaseUsd: 0,
    })
    // The flag and a USD worst case alone do not hold: the token worst case is required too.
    delete process.env.MEXERICA_AI_GATEWAY_HOSTED_TOOL_WORST_CASE_TOKENS
    process.env.MEXERICA_AI_GATEWAY_HOSTED_TOOLS = 'true'
    process.env.MEXERICA_AI_GATEWAY_HOSTED_TOOL_WORST_CASE_USD = '0.05'
    expect(mexericaAiGatewayConfig()).toMatchObject({
      hostedTools: false,
      hostedToolWorstCaseTokens: 0,
      hostedToolWorstCaseUsd: 0.05,
    })
    process.env.MEXERICA_AI_GATEWAY_HOSTED_TOOL_WORST_CASE_TOKENS = '250000'
    expect(mexericaAiGatewayConfig()).toMatchObject({
      hostedTools: true,
      hostedToolWorstCaseTokens: 250000,
      hostedToolWorstCaseUsd: 0.05,
    })
    process.env.MEXERICA_AI_GATEWAY_HOSTED_TOOL_WORST_CASE_USD = '-1'
    expect(() => mexericaAiGatewayConfig()).toThrow(TypeError)
  })
})

test('enables pruning only by explicit deployment configuration', () => {
  delete process.env.MEXERICA_AI_GATEWAY_L2_PRUNE
  expect(mexericaAiGatewayConfig()).toHaveProperty('l2Prune', false)
  process.env.MEXERICA_AI_GATEWAY_L2_PRUNE = 'true'
  expect(mexericaAiGatewayConfig()).toHaveProperty('l2Prune', true)
  process.env.MEXERICA_AI_GATEWAY_L2_PRUNE = 'false'
  expect(mexericaAiGatewayConfig()).toHaveProperty('l2Prune', false)
})

test('enables stable prefix only by explicit deployment configuration', () => {
  delete process.env.MEXERICA_AI_GATEWAY_STABLE_PREFIX
  expect(mexericaAiGatewayConfig()).toHaveProperty('stablePrefix', false)
  process.env.MEXERICA_AI_GATEWAY_STABLE_PREFIX = 'true'
  expect(mexericaAiGatewayConfig()).toHaveProperty('stablePrefix', true)
  process.env.MEXERICA_AI_GATEWAY_STABLE_PREFIX = 'false'
  expect(mexericaAiGatewayConfig()).toHaveProperty('stablePrefix', false)
})
