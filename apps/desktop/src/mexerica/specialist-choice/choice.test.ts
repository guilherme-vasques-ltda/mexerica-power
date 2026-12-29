// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { specialistChoice } from './choice.ts'

import type { BergaBot, BergaProposal } from '../berga/contract.ts'

const offer: BergaProposal = {
  id: 'offer',
  kind: 'handoff',
  name: 'Vendas',
  role: 'Help with a commercial question.',
  botId: 'sales',
  originSessionId: 'inbox',
  createdAt: '2026-12-29T12:00:00.000Z',
}

const sales: BergaBot = {
  botId: 'sales',
  name: 'Vendas',
  summary: 'Negotiations',
  ready: true,
  busy: false,
  capabilities: [],
  access: 'delegate',
  owned: true,
}

test('focuses on one current specialist that the person owns', () => {
  const matching = specialistChoice(
    {
      proposals: [offer, { ...offer, id: 'other-offer', originSessionId: 'other' }],
      bots: [sales],
    },
    { sessionId: 'inbox' },
    new Set(),
  )

  assert.deepEqual(matching, { proposal: offer, specialist: sales })
  for (const bot of [
    { ...sales, owned: false, access: 'group' as const },
    { ...sales, ready: false },
    { ...sales, botId: 'other' },
  ]) {
    assert.equal(
      specialistChoice({ proposals: [offer], bots: [bot] }, { sessionId: 'inbox' }, new Set()),
      undefined,
    )
  }
})

test('channel offers stay in the exact owner chat and cannot route back to that Agent', () => {
  const privateOffer = { ...offer, originChannelId: 'owner-chat' }
  const page = { proposals: [privateOffer], bots: [sales] }

  assert.equal(
    specialistChoice(page, { sessionId: 'different-chat', agentId: 'inbox' }, new Set()),
    undefined,
  )
  assert.equal(specialistChoice(page, { sessionId: 'inbox' }, new Set()), undefined)
  assert.ok(specialistChoice(page, { sessionId: 'owner-chat', agentId: 'inbox' }, new Set()))
  const loop = { ...privateOffer, botId: 'inbox' }

  assert.equal(
    specialistChoice(
      { proposals: [loop], bots: [{ ...sales, botId: 'inbox' }] },
      { sessionId: 'owner-chat', agentId: 'inbox' },
      new Set(),
    ),
    undefined,
  )
})

test('does not pick between competing offers or repeat an offer the person dismissed', () => {
  const scope = { sessionId: 'inbox' }

  assert.equal(
    specialistChoice(
      { proposals: [offer, { ...offer, id: 'another' }], bots: [sales] },
      scope,
      new Set(),
    ),
    undefined,
  )
  assert.equal(
    specialistChoice({ proposals: [offer], bots: [sales] }, scope, new Set(['offer'])),
    undefined,
  )
})
