import { afterEach, expect, test } from 'bun:test'

import { mexericaPublicBotsConfig } from './mexerica-public-bots'

const NAMES = [
  'MEXERICA_PUBLIC_BOTS',
  'MEXERICA_PUBLIC_BOTS_MCP_URL',
  'MEXERICA_PUBLIC_BOTS_DAILY_TURNS',
  'MEXERICA_PUBLIC_BACKEND_URL',
  // The older name, read when the new one is unset.
  'NUPHOS_PUBLIC_BACKEND_URL',
] as const
const saved = NAMES.map((name) => [name, process.env[name]] as const)

function configured(env: Partial<Record<(typeof NAMES)[number], string>>) {
  for (const name of NAMES) {
    if (env[name] === undefined) delete process.env[name]
    else process.env[name] = env[name]
  }

  return mexericaPublicBotsConfig()
}

afterEach(() => {
  for (const [name, value] of saved) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
})

test('on by default, with the guest turn under the server’s public address', () => {
  expect(configured({ MEXERICA_PUBLIC_BACKEND_URL: 'https://api.example.com/' })).toEqual({
    enabled: true,
    guestTurnMcpUrl: 'https://api.example.com/mexerica-guest-turn/mcp',
    dailyTurns: 20,
  })
})

test('false turns them off', () => {
  expect(
    configured({
      MEXERICA_PUBLIC_BOTS: 'false',
      MEXERICA_PUBLIC_BACKEND_URL: 'https://api.example.com',
    }).enabled,
  ).toBe(false)
})

test('a server its runtimes cannot reach over https:// keeps them off', () => {
  expect(configured({}).enabled).toBe(false)
  expect(configured({ MEXERICA_PUBLIC_BACKEND_URL: 'http://localhost:3000' }).enabled).toBe(false)
  expect(
    configured({
      MEXERICA_PUBLIC_BACKEND_URL: 'http://localhost:3000',
      MEXERICA_PUBLIC_BOTS_MCP_URL: 'https://guests.example.com/mcp',
    }),
  ).toMatchObject({ enabled: true, guestTurnMcpUrl: 'https://guests.example.com/mcp' })
})
