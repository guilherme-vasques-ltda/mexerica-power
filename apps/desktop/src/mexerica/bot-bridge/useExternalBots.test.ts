import assert from 'node:assert/strict'
import { test } from 'node:test'

import { bridgeRequest } from '../../../shared/mexerica/bot-bridge'
import { chooseExternalDestination, externalMention } from './useExternalBots'

const team = 'a'.repeat(24)
const id = '11111111-1111-4111-8111-111111111111'
const room = '22222222-2222-4222-8222-222222222222'
const direct = '33333333-3333-4333-8333-333333333333'
const request = '44444444-4444-4444-8444-444444444444'
const link = {
  id,
  name: 'Sabiá',
  account: 'Fictícia',
  provider: 'Grok Bot' as const,
  activation: 'manual' as const,
  conversations: [
    { channel: room, kind: 'room' as const, paused: true },
    { channel: direct, kind: 'direct' as const },
  ],
}

test('private link and group mention do not fall through or share pause', () => {
  assert.equal(chooseExternalDestination([link], direct, []).link, link)
  assert.deepEqual(chooseExternalDestination([link], room, []), { link: undefined, refused: false })
  assert.deepEqual(chooseExternalDestination([link], room, [externalMention(id)]), {
    refused: true,
  })
  assert.deepEqual(chooseExternalDestination([], room, [externalMention(id)]), { refused: true })
  const open = { ...link, conversations: [{ channel: room, kind: 'room' as const }] }

  assert.equal(chooseExternalDestination([open], room, [externalMention(id)]).link, open)
  assert.deepEqual(chooseExternalDestination([open], room, [externalMention(id), 'native']), {
    refused: true,
  })
})

test('IPC builds only a fixed authenticated route and operation', () => {
  const ask = { kind: 'ask', id, channel: room, request, text: 'Text' } as const

  assert.deepEqual(bridgeRequest(team, { ...ask, url: 'https://invalid.example' }), {
    path: `/mexerica-bot-bridge/owner/${team}`,
    body: ask,
  })
  assert.throws(() => bridgeRequest(team, { ...ask, channel: '../x' }))
  assert.throws(() => bridgeRequest(team, { kind: 'raw', url: 'https://invalid.example' }))
})
