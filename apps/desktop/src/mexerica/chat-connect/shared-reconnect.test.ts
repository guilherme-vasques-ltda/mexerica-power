import assert from 'node:assert/strict'
import test from 'node:test'

import type { TeamConnection } from '../composio/team-contract.ts'

test('only administrators get an explicit list of matching unready connections when in-place recovery is supported', async () => {
  const module = await import('./shared-reconnect.ts').catch(() => null)

  assert.ok(module, 'shared reconnection choices are not available')
  const rows = [
    { id: 'first', serviceName: 'Notes', toolkit: 'notion', status: 'needs_reconnect', admin: {} },
    {
      id: 'second',
      serviceName: 'Notes',
      toolkit: 'notion',
      status: 'active',
      stopped: true,
      admin: {},
    },
    { id: 'active', serviceName: 'Notes', toolkit: 'notion', status: 'active', admin: {} },
    {
      id: 'other',
      serviceName: 'Calendar',
      toolkit: 'calendar',
      status: 'needs_reconnect',
      admin: {},
    },
    { id: 'hidden', serviceName: 'Notes', toolkit: 'notion', status: 'needs_reconnect' },
  ] as TeamConnection[]
  const enabled = { connections: true, teamConnections: true, teamReconnect: true } as const
  const ids = (role: string | undefined, supported = true) =>
    module
      .sharedReconnectTargets(rows, 'Notes', role, supported ? enabled : undefined)
      .map((row) => row.id)

  assert.deepEqual(ids('MEMBER'), [])
  assert.deepEqual(ids(undefined), [])
  assert.deepEqual(ids('ADMINISTRATOR', false), [])
  assert.deepEqual(ids('ADMINISTRATOR'), ['first', 'second'])
})
