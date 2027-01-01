import { expect, test } from 'bun:test'

import { grokBridgeScopes, offBridgeProviders, privateAddressOn } from './bot-bridge'

const scope = { teamId: 'a'.repeat(24), userId: 'b'.repeat(24) }
const other = { teamId: 'c'.repeat(24), userId: 'd'.repeat(24) }
const entry = (pair: typeof scope) => `${pair.teamId}:${pair.userId}`
const prod = { nodeEnv: 'production', localStack: false, server: { listenHost: undefined } }
const dev = { nodeEnv: 'development', localStack: true, server: { listenHost: 'localhost' } }

const off = { global: false, allowed: [], disabledTeams: [] }

test('production defaults to all teams, with an explicit team opt-out and a server switch', () => {
  expect(grokBridgeScopes(prod)).toEqual({ global: true, allowed: [], disabledTeams: [] })
  expect(grokBridgeScopes(prod, 'true', '', other.teamId)).toEqual({
    global: true,
    allowed: [],
    disabledTeams: [other.teamId],
  })
  for (const enabled of ['false', '1', 'yes', 'TRUE'])
    expect(grokBridgeScopes(prod, enabled, entry(scope))).toEqual(off)
  expect(grokBridgeScopes(prod, 'false', entry(scope), other.teamId)).toEqual({
    ...off,
    disabledTeams: [other.teamId],
  })
  expect(() => grokBridgeScopes(prod, 'true', '', '*')).toThrow('invalid disabled team')
  expect(() => grokBridgeScopes(prod, 'false', '', '*')).toThrow('invalid disabled team')
  expect(grokBridgeScopes(dev)).toEqual(off)
  expect(() => grokBridgeScopes(dev, 'true')).toThrow('explicit list')
})

test('a populated allowlist keeps the restricted pilot behavior', () => {
  for (const core of [prod, dev]) {
    expect(grokBridgeScopes(core, 'true', `${entry(scope)}, ${entry(other)}`)).toEqual({
      global: false,
      allowed: [scope, other],
      disabledTeams: [],
    })
    for (const list of ['*', scope.teamId, `${entry(scope)},`, `${entry(scope)},${entry(scope)}`])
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

test('Dots is on unless it is switched off', () => {
  expect(offBridgeProviders()).toEqual([])
  expect(offBridgeProviders('true')).toEqual([])
  expect(offBridgeProviders('false')).toEqual(['dots'])
})

test('the private address is on unless it is switched off', () => {
  expect(privateAddressOn()).toBe(true)
  expect(privateAddressOn('true')).toBe(true)
  expect(privateAddressOn('false')).toBe(false)
})
