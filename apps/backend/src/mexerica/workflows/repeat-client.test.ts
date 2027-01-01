import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { workflowRepeatMode } from './repeat-client'

import type { TeamAuthVariables } from '@/mexerica/projects/route-env'

async function mode(client?: string, caller = 'human', supportsCheck = false) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.get('/', (c) => {
    if (caller !== 'anonymous') c.set('sessionId', 'sign-in')
    if (caller === 'key' || caller === 'agent-token')
      c.set('cliToken', { kind: caller === 'key' ? 'personal' : 'agent' } as never)
    if (caller === 'run') c.set('agentRun', true)
    if (caller === 'preview') c.set('previewConversationOwnerUserId', 'owner')
    if (caller === 'reserved') c.set('reservedObserver', '')

    return c.text(workflowRepeatMode(c))
  })

  const headers = new Headers()

  if (client) headers.set('x-atlas-client', client)
  if (supportsCheck) headers.set('x-atlas-workflow-repeat-check', '1')

  return (await app.request('/', { headers })).text()
}

test.each(['0.170.0', '0.183.0', '0.185.0', '0.186.0', '0.186.1'])(
  'an older Desktop %s with a sign-in keeps old recovery',
  async (version) => {
    expect(await mode(`nuphos-desktop/${version}`)).toBe('legacy-desktop')
  },
)

test.each(['anonymous', 'key', 'agent-token', 'run', 'preview', 'reserved'])(
  'an old version does not change the rules for a %s caller',
  async (caller) => {
    expect(await mode('nuphos-desktop/0.186.0', caller)).toBe('confirm')
  },
)

test('only a known older desktop without the confirmation screen keeps old recovery', async () => {
  for (const client of [
    undefined,
    'nuphos-desktop/0.187.0',
    'nuphos-desktop/1.0.0',
    'nuphos-desktop/0.186',
    'nuphos-ios/0.84.0',
    'nuphos-android/0.84.0',
    'nuphos-cli/0.84.0',
  ])
    expect(await mode(client)).toBe('confirm')

  expect(await mode('nuphos-desktop/0.185.0', 'human', true)).toBe('confirm')
})
