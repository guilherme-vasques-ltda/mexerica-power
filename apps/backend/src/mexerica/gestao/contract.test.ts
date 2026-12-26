import { describe, expect, test } from 'bun:test'

import {
  GESTAO_CAPABILITIES,
  GESTAO_CONTRACT_VERSION,
  capabilitiesFor,
  gestaoMe,
  readGestaoMe,
} from './contract'

describe('contract v1', () => {
  test('only accounts and the machine stock can be changed, and only by the owner', () => {
    const changes = GESTAO_CAPABILITIES.filter((capability) => !/\.(read|search)$/.test(capability))

    expect(changes).toEqual(['people.act', 'stock.write'])
    for (const capability of [...changes, 'people.read', 'stock.read'] as const)
      expect(capabilitiesFor('viewer')).not.toContain(capability)
  })

  test('the owner gets every capability; a viewer does not read the access record', () => {
    expect(capabilitiesFor('owner')).toEqual([...GESTAO_CAPABILITIES])
    expect(capabilitiesFor('viewer')).not.toContain('connectors.read')
    expect(capabilitiesFor('viewer')).not.toContain('audit.read')
    expect(capabilitiesFor('viewer')).not.toContain('sessions.read')
    expect(capabilitiesFor('viewer')).not.toContain('stock.read')
    expect(capabilitiesFor('viewer')).not.toContain('stock.write')
  })

  test('a role the server does not know grants nothing', () => {
    for (const role of ['admin', 'OWNER', '', null, undefined, 1]) {
      expect(capabilitiesFor(role)).toEqual([])
    }
  })

  test('what this server sends is what the panel reads', () => {
    const body = JSON.parse(JSON.stringify(gestaoMe({ id: 'op-1', role: 'owner' })))

    expect(body.contract).toBe(GESTAO_CONTRACT_VERSION)
    expect(readGestaoMe(body).capabilities).toEqual([...GESTAO_CAPABILITIES])
  })

  test('a newer server: capabilities and fields the panel does not know are dropped', () => {
    const body = {
      ...gestaoMe({ id: 'op-1', role: 'viewer' }),
      capabilities: ['accounts.read', 'accounts.block', 'teams.read'],
      future: { anything: true },
    }

    expect(readGestaoMe(body).capabilities).toEqual(['accounts.read', 'teams.read'])
  })

  test('an older server, a missing field or another contract offers nothing', () => {
    for (const body of [
      null,
      'text',
      {},
      { contract: GESTAO_CONTRACT_VERSION },
      { contract: GESTAO_CONTRACT_VERSION, capabilities: 'overview.read' },
      { contract: 'v2', capabilities: ['overview.read'] },
      { capabilities: ['overview.read'] },
    ]) {
      expect(readGestaoMe(body).capabilities).toEqual([])
    }
  })
})
