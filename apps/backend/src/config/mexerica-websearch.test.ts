import { afterEach, describe, expect, test } from 'bun:test'

import { legacyKey } from './env'
import { mexericaDirectSearchConfig, mexericaWebsearchConfig } from './mexerica-websearch'

const names = [
  'MEXERICA_WEBSEARCH',
  'MEXERICA_WEBSEARCH_TURN_CAP_USD',
  'MEXERICA_WEBSEARCH_DIRECT_REQUEST_CAP_USD',
  'MEXERICA_WEBSEARCH_DIRECT_TEAM_CAPS',
  'MEXERICA_WEBSEARCH_TASK_CAP_USD',
  'MEXERICA_WEBSEARCH_MAX_CALLS_PER_TURN',
  'MEXERICA_WEBSEARCH_TIMEOUT_MS',
  'MEXERICA_WEBSEARCH_MAX_RESPONSE_BYTES',
  'MEXERICA_WEBSEARCH_BLOCKED_DOMAINS',
  'MEXERICA_WEBSEARCH_ALLOWED_DOMAINS',
  'MEXERICA_WEBSEARCH_ENABLED_RECIPES',
  'MEXERICA_WEBSEARCH_PAID_FALLBACK',
  'MEXERICA_WEBSEARCH_BRAVE_API_KEY',
  'MEXERICA_WEBSEARCH_TAVILY_API_KEY',
] as const
const KEYS = [...names, ...names.map(legacyKey)]

const saved = new Map(KEYS.map((key) => [key, process.env[key]]))

function clearAll() {
  for (const key of KEYS) Reflect.deleteProperty(process.env, key)
}

afterEach(() => {
  for (const key of KEYS) {
    const prev = saved.get(key)

    if (prev === undefined) Reflect.deleteProperty(process.env, key)
    else process.env[key] = prev
  }
})

describe('mexericaWebsearchConfig', () => {
  test('uses safe disabled defaults', () => {
    clearAll()

    expect(mexericaWebsearchConfig()).toEqual({
      enabled: false,
      turnCapUsd: 0.02,
      taskCapUsd: 0.1,
      maxCallsPerTurn: 8,
      timeoutMs: 15_000,
      maxResponseBytes: 1_048_576,
      blockedDomains: [],
      allowedDomains: [],
      enabledRecipes: [],
      paidFallback: false,
      keys: {},
    })
  })

  test('normalizes domain lists, recipe names, and keys', () => {
    clearAll()
    process.env.MEXERICA_WEBSEARCH = 'true'
    process.env.MEXERICA_WEBSEARCH_PAID_FALLBACK = '1'
    process.env.MEXERICA_WEBSEARCH_BLOCKED_DOMAINS = ' *.Internal.CORP., www.Evil.org '
    process.env.MEXERICA_WEBSEARCH_ALLOWED_DOMAINS = 'docs.Example.com, github.com'
    process.env.MEXERICA_WEBSEARCH_ENABLED_RECIPES = 'exa-public, duckduckgo'
    process.env.MEXERICA_WEBSEARCH_BRAVE_API_KEY = 'brave-test-key'
    process.env.MEXERICA_WEBSEARCH_TAVILY_API_KEY = 'tavily-test-key'

    expect(mexericaWebsearchConfig()).toMatchObject({
      enabled: true,
      paidFallback: true,
      blockedDomains: ['internal.corp', 'evil.org'],
      allowedDomains: ['docs.example.com', 'github.com'],
      enabledRecipes: ['exa-public', 'duckduckgo'],
      keys: {
        brave: 'brave-test-key',
        tavily: 'tavily-test-key',
      },
    })
  })

  test('rejects invalid caps, timeouts, domains, and recipe names', () => {
    clearAll()
    process.env.MEXERICA_WEBSEARCH_TURN_CAP_USD = '-1'
    expect(() => mexericaWebsearchConfig()).toThrow()

    clearAll()
    process.env.MEXERICA_WEBSEARCH_TIMEOUT_MS = '200'
    expect(() => mexericaWebsearchConfig()).toThrow()

    clearAll()
    process.env.MEXERICA_WEBSEARCH_BLOCKED_DOMAINS = 'https://bad.example/path'
    expect(() => mexericaWebsearchConfig()).toThrow()

    clearAll()
    process.env.MEXERICA_WEBSEARCH_ENABLED_RECIPES = 'bad recipe!'
    expect(() => mexericaWebsearchConfig()).toThrow()
  })
})

test('an unset or empty flag permits direct search without enabling automatic search', () => {
  clearAll()
  expect(mexericaDirectSearchConfig()).toEqual({
    enabled: true,
    installationCapMicros: 5_000_000,
    teamCaps: new Map(),
  })
  process.env.MEXERICA_WEBSEARCH = ''
  process.env.MEXERICA_WEBSEARCH_DIRECT_REQUEST_CAP_USD = ''
  process.env.MEXERICA_WEBSEARCH_DIRECT_TEAM_CAPS = ''
  expect(mexericaDirectSearchConfig()).toEqual({
    enabled: true,
    installationCapMicros: 5_000_000,
    teamCaps: new Map(),
  })
  process.env.NUPHOS_WEBSEARCH = 'false'
  expect(mexericaDirectSearchConfig().enabled).toBe(false)
  process.env.MEXERICA_WEBSEARCH = 'false'
  expect(mexericaDirectSearchConfig().enabled).toBe(false)
  expect(mexericaWebsearchConfig().enabled).toBe(false)
  expect(mexericaWebsearchConfig().turnCapUsd).toBeCloseTo(0.02, 8)
})

test('explicit direct caps are preserved, including zero, without changing the automatic limit', () => {
  clearAll()
  const team = '64b000000000000000000012'

  process.env.MEXERICA_WEBSEARCH_DIRECT_REQUEST_CAP_USD = '0'
  process.env.MEXERICA_WEBSEARCH_DIRECT_TEAM_CAPS = `${team}=0`
  expect(mexericaDirectSearchConfig()).toEqual({
    enabled: true,
    installationCapMicros: 0,
    teamCaps: new Map([[team, 0]]),
  })
  process.env.MEXERICA_WEBSEARCH_DIRECT_REQUEST_CAP_USD = '3'
  process.env.MEXERICA_WEBSEARCH_DIRECT_TEAM_CAPS = `${team}=2.25`
  expect(mexericaDirectSearchConfig()).toEqual({
    enabled: true,
    installationCapMicros: 3_000_000,
    teamCaps: new Map([[team, 2_250_000]]),
  })
  expect(mexericaWebsearchConfig().turnCapUsd).toBeCloseTo(0.02, 8)
  process.env.MEXERICA_WEBSEARCH_DIRECT_TEAM_CAPS = `${team}=2.25,${team}=3`
  expect(() => mexericaDirectSearchConfig()).toThrow()
})
