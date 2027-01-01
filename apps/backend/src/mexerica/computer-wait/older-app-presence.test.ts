import { expect, test } from 'bun:test'

import { presenceForApp } from './older-app-presence'

import type { BotPresence } from '@/lib/agent/bot-presence'

const missing: BotPresence = { state: 'offline', reason: 'agent_unavailable' }
const limited: BotPresence = { state: 'offline', reason: 'usage_limit', resetsAt: 'later' }
const reasonFor = (client?: string) =>
  presenceForApp([{ sessionId: 'a', presence: missing }], client)[0]

test.each([
  'nuphos-desktop/0.187.0',
  'nuphos-desktop/1.0.0',
  'nuphos-ios/0.85.0',
  'nuphos-android/1.60.0',
])('%s is told the tool is missing', (client) => {
  expect(reasonFor(client)).toEqual({ sessionId: 'a', presence: missing })
})

test.each([
  'nuphos-desktop/0.183.0',
  'nuphos-desktop/0.186.0',
  'nuphos-ios/0.84.1',
  'nuphos-android/1.58.0',
  'nuphos-desktop/dev',
  'nuphos-cli/9.0.0',
  undefined,
])('%s is told the computer is offline, as before', (client) => {
  expect(reasonFor(client)).toEqual({
    sessionId: 'a',
    presence: { state: 'offline', reason: 'computer_offline' },
  })
})

test('every other state reaches an older app unchanged', () => {
  const agents = [{ presence: limited }, { presence: { state: 'busy' } as BotPresence }, {}]

  expect(presenceForApp(agents, 'nuphos-desktop/0.183.0')).toEqual(agents)
})
