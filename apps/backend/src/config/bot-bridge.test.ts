import { expect, test } from 'bun:test'

import { grokBridgeScopes } from './bot-bridge'

const scope = { teamId: 'a'.repeat(24), userId: 'b'.repeat(24) }
const other = { teamId: 'c'.repeat(24), userId: 'd'.repeat(24) }
const entry = (pair: typeof scope) => `${pair.teamId}:${pair.userId}`
const prod = { nodeEnv: 'production', localStack: false, server: { listenHost: undefined } }
const dev = { nodeEnv: 'development', localStack: true, server: { listenHost: 'localhost' } }

test('Grok stays off unless explicitly enabled, even with a populated allowlist', () => {
  for (const enabled of [undefined, 'false', '1', 'yes', 'TRUE'])
    expect(grokBridgeScopes(prod, enabled, entry(scope))).toEqual([])
})

test('production and loopback development require exact team and holder pairs', () => {
  for (const core of [prod, dev]) {
    expect(grokBridgeScopes(core, 'true', `${entry(scope)}, ${entry(other)}`)).toEqual([
      scope,
      other,
    ])
    for (const list of [
      undefined,
      '*',
      scope.teamId,
      `${entry(scope)},`,
      `${entry(scope)},${entry(scope)}`,
    ])
      expect(() => grokBridgeScopes(core, 'true', list)).toThrow('explicit list')
  }
  for (const core of [
    { ...prod, localStack: true },
    { ...dev, localStack: false },
    { ...dev, server: { listenHost: undefined } },
    { ...prod, nodeEnv: 'test' },
  ])
    expect(() => grokBridgeScopes(core, 'true', entry(scope))).toThrow('environment')
})
