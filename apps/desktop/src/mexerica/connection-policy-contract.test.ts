import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  connectionPolicies,
  connectionPoliciesUnavailable,
  policyReach,
} from './connection-policy-contract.ts'

import type { ConnectionPolicyEntry } from './connection-policy-contract.ts'

const entry = (policy: ConnectionPolicyEntry['policy']): ConnectionPolicyEntry => ({
  connection: 'personal:64b5f1c2e4b0a1d2c3e4f5c1',
  source: 'personal',
  service: 'google-drive',
  name: 'Drive 1',
  account: 'owner@example.com',
  reach: 'dispatch',
  applicableEffects: ['read', 'create', 'edit', 'delete'],
  policy,
})

test('reads the version 1 answer of a new server', () => {
  const answer = { version: 1, connections: [entry({ mode: 'unset', effects: [], revision: 0 })] }

  assert.deepEqual(connectionPolicies(answer), answer)
})

test('a Mexerica Plugins connection from the server is read, not refused', () => {
  const answer = {
    version: 1,
    connections: [
      {
        ...entry({ mode: 'selected', effects: ['read'], revision: 1 }),
        connection: 'composio:64b5f1c2e4b0a1d2c3e4f5c2',
        source: 'composio' as const,
        service: 'notion',
      },
    ],
  }

  assert.deepEqual(connectionPolicies(answer), answer)
  assert.throws(() =>
    connectionPolicies({
      version: 1,
      connections: [{ ...answer.connections[0], source: 'other' }],
    }),
  )
})

test('an unknown version or a missing body leaves the editor hidden', () => {
  assert.equal(connectionPolicies({ version: 2, connections: [] }), null)
  assert.equal(connectionPolicies(null), null)
})

test('a malformed policy is refused instead of being guessed', () => {
  for (const policy of [
    { mode: 'everything', effects: [], revision: 0 },
    { mode: 'selected', effects: ['send'], revision: 1 },
    { mode: 'selected', effects: ['read'], revision: -1 },
    { mode: 'selected', effects: ['read'] },
  ]) {
    assert.throws(() => connectionPolicies({ version: 1, connections: [entry(policy as never)] }))
  }
})

const atlasError = (status: number, code: string, message: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ status, code, message })}`)

test('an older server without the route hides the editor; a refusal from a new one does not', () => {
  assert.equal(connectionPoliciesUnavailable(atlasError(404, 'route_not_found', 'Not Found')), true)
  assert.equal(connectionPoliciesUnavailable(atlasError(404, 'not_found', 'Bot not found')), false)
  assert.equal(connectionPoliciesUnavailable(atlasError(403, 'session_required', 'Sign in')), false)
})

test('the summary lists what is allowed and keeps unclassified actions blocked unless all is chosen', () => {
  assert.deepEqual(policyReach(entry({ mode: 'selected', effects: ['read'], revision: 1 })), {
    allowed: ['read'],
    blocked: ['create', 'edit', 'delete'],
    unclassifiedAllowed: false,
  })
  assert.deepEqual(
    policyReach(entry({ mode: 'all', effects: [], revision: 2 })).unclassifiedAllowed,
    true,
  )
  assert.deepEqual(policyReach(entry({ mode: 'none', effects: [], revision: 3 })).allowed, [])
})
