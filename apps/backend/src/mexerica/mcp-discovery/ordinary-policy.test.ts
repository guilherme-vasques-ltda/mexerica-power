import { expect, test } from 'bun:test'

import { resolveOrdinaryPolicy } from './ordinary-policy'

import type { ConnectionPolicy } from '@/mexerica/connection-policy'

const scope = { teamId: 'fixture-team', botId: 'fixture-chat', connection: 'mcp:fixture-library' }
const store = (policy: ConnectionPolicy | null) => ({ read: () => Promise.resolve(policy) })

test('ordinary MCP preserves an unconfigured connection only with explicit scoped selection', async () => {
  expect(await resolveOrdinaryPolicy(scope, false, store(null))).toBeUndefined()
  expect(await resolveOrdinaryPolicy(scope, true, store(null))).toEqual({
    kind: 'legacy',
    revision: 0,
  })
})

test('any configured denial blocks ordinary MCP and never falls back to legacy', async () => {
  for (const policy of [
    { mode: 'none', effects: [], revision: 2 } as const,
    { mode: 'selected', effects: ['read'], revision: 2 } as const,
    { mode: 'all', effects: [], revision: 0 } as const,
  ]) {
    expect(
      await resolveOrdinaryPolicy(scope, true, store({ ...policy, effects: [...policy.effects] })),
    ).toBeUndefined()
  }
  expect(
    await resolveOrdinaryPolicy(scope, false, store({ mode: 'all', effects: [], revision: 3 })),
  ).toEqual({ kind: 'all', revision: 3 })
})
