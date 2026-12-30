import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  botSetupPage,
  bridgeRequest,
  chooseExternalDestination,
  externalMention,
  isAgentLink,
  linkProviderId,
} from '../../../shared/mexerica/bot-bridge.ts'
import { readCapabilities } from '../../../shared/mexerica/bot-bridge-capabilities.ts'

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

test('provider contract: older servers mean Grok; unknown providers are not offered', () => {
  assert.deepEqual(readCapabilities(undefined), {
    providers: [{ id: 'grok', wake: 'bell' }],
    agents: [],
    privateAddress: [],
    schedule: false,
  })
  assert.deepEqual(readCapabilities({ providers: [] }).providers, [])
  assert.deepEqual(readCapabilities({ providers: [{ id: 'future', wake: 'poll' }] }).providers, [])
  assert.deepEqual(
    readCapabilities({
      providers: [
        { id: 'grok', wake: 'bell' },
        { id: 'muse', wake: 'poll' },
        { id: 'capy', wake: 'api' },
        { id: 'muse', wake: 'bell' },
      ],
      agents: ['capy', 'devin', 'capy', 'other'],
    }),
    {
      providers: [
        { id: 'grok', wake: 'bell' },
        { id: 'muse', wake: 'poll' },
      ],
      agents: ['capy', 'devin'],
      privateAddress: [],
      schedule: false,
    },
  )
  assert.equal(linkProviderId({}), 'grok')
  assert.equal(linkProviderId({ providerId: 'muse' }), 'muse')
  assert.deepEqual(bridgeRequest(team, { kind: 'capabilities', extra: 1 }).body, {
    kind: 'capabilities',
  })
  assert.deepEqual(
    bridgeRequest(team, { kind: 'invite', name: 'Muse', account: 'Muse', provider: 'muse' }).body,
    { kind: 'invite', name: 'Muse', account: 'Muse', provider: 'muse' },
  )
  assert.deepEqual(bridgeRequest(team, { kind: 'invite', name: 'Grok', account: 'Grok' }).body, {
    kind: 'invite',
    name: 'Grok',
    account: 'Grok',
  })
  assert.throws(() =>
    bridgeRequest(team, { kind: 'invite', name: 'x', account: 'x', provider: 'capy' }),
  )
})

test('routine operations carry only the link, the pasted values and a switch', () => {
  assert.deepEqual(
    bridgeRequest(team, { kind: 'bell', id, url: ' https://grok.com/r ', key: ' k ', extra: 1 })
      .body,
    { kind: 'bell', id, url: 'https://grok.com/r', key: 'k' },
  )
  assert.deepEqual(bridgeRequest(team, { kind: 'bell-switch', id, on: false }).body, {
    kind: 'bell-switch',
    id,
    on: false,
  })
  assert.deepEqual(bridgeRequest(team, { kind: 'bell-test', id, url: 'x' }).body, {
    kind: 'bell-test',
    id,
  })
  assert.throws(() => bridgeRequest(team, { kind: 'bell-switch', id, on: 'yes' }))
  assert.throws(() => bridgeRequest(team, { kind: 'bell', id, url: '', key: 'k' }))
  assert.deepEqual(botSetupPage('grok'), { url: 'https://grok.com/', title: 'Grok' })
  assert.throws(() => botSetupPage('https://evil.example'))
})

test('delivery needs the exact server capability and no new request shape', () => {
  assert.equal(readCapabilities(undefined).delivery, undefined)
  assert.equal(readCapabilities({ delivery: true }).delivery, undefined)
  assert.equal(readCapabilities({ delivery: 2 }).delivery, undefined)
  assert.equal(readCapabilities({ delivery: 1 }).delivery, 1)
  assert.deepEqual(bridgeRequest(team, { kind: 'list', delivery: 1 }).body, { kind: 'list' })
})

test('history receipts are version-gated and request only validated IDs in the conversation', () => {
  assert.equal(readCapabilities({ requestReceipts: true }).requestReceipts, undefined)
  assert.equal(readCapabilities({ requestReceipts: 1 }).requestReceipts, 1)
  const op = { kind: 'receipts', channel: room, requestIds: [request] }

  assert.deepEqual(bridgeRequest(team, op).body, op)
  assert.throws(() => bridgeRequest(team, { ...op, requestIds: ['../../other'] }))
  assert.throws(() => bridgeRequest(team, { ...op, requestIds: [] }))
  assert.throws(() => bridgeRequest(team, { ...op, requestIds: Array(101).fill(request) }))
})

test('agent operations carry the provider, a pasted key and a checked organization only', () => {
  assert.deepEqual(bridgeRequest(team, { kind: 'agent-status', provider: 'capy' }).body, {
    kind: 'agent-status',
  })
  assert.deepEqual(
    bridgeRequest(team, { kind: 'agent-connect', provider: 'capy', key: ' k ', extra: 1 }).body,
    { kind: 'agent-connect', provider: 'capy', key: 'k' },
  )
  assert.deepEqual(
    bridgeRequest(team, { kind: 'agent-connect', provider: 'devin', key: 'k', org: 'org-team' })
      .body,
    { kind: 'agent-connect', provider: 'devin', key: 'k', org: 'org-team' },
  )
  assert.throws(() =>
    bridgeRequest(team, { kind: 'agent-connect', provider: 'devin', key: 'k', org: '../x' }),
  )
  assert.throws(() => bridgeRequest(team, { kind: 'agent-connect', provider: 'grok', key: 'k' }))
  assert.deepEqual(bridgeRequest(team, { kind: 'agent-remotes', provider: 'devin' }).body, {
    kind: 'agent-remotes',
    provider: 'devin',
  })
  assert.deepEqual(
    bridgeRequest(team, { kind: 'agent-open', provider: 'capy', remote: 'jam_1', name: ' Docs ' })
      .body,
    { kind: 'agent-open', provider: 'capy', remote: 'jam_1', name: 'Docs' },
  )
  assert.throws(() =>
    bridgeRequest(team, { kind: 'agent-open', provider: 'capy', remote: '../x', name: 'x' }),
  )
  assert.deepEqual(bridgeRequest(team, { kind: 'agent-disconnect', provider: 'capy' }).body, {
    kind: 'agent-disconnect',
    provider: 'capy',
  })
  assert.equal(isAgentLink({ providerId: 'capy' }), true)
  assert.equal(isAgentLink({ providerId: 'grok' }), false)
  assert.equal(isAgentLink({}), false)
})

test('the private address is offered only for an announced provider, and rotate carries only the link', () => {
  assert.deepEqual(
    readCapabilities({
      providers: [
        { id: 'grok', wake: 'bell' },
        { id: 'muse', wake: 'poll' },
        { id: 'dots', wake: 'poll' },
      ],
      agents: [],
      privateAddress: ['muse', 'dots', 'dots', 'grok', 'other'],
    }).privateAddress,
    ['muse', 'dots', 'grok'],
  )
  assert.deepEqual(
    readCapabilities({
      providers: [{ id: 'grok', wake: 'bell' }],
      agents: [],
      privateAddress: ['dots'],
    }).privateAddress,
    [],
  )
  assert.deepEqual(bridgeRequest(team, { kind: 'rotate', id, credential: 'x' }).body, {
    kind: 'rotate',
    id,
  })
  assert.throws(() => bridgeRequest(team, { kind: 'rotate', id: '../x' }))
  assert.deepEqual(
    bridgeRequest(team, { kind: 'invite', name: 'Dots', account: 'Dots', provider: 'dots' }).body,
    { kind: 'invite', name: 'Dots', account: 'Dots', provider: 'dots' },
  )
})

test('check-in times carry whole hours and a plain time zone only', () => {
  const hours = { kind: 'schedule', id, from: 9, to: 17, timeZone: 'America/Sao_Paulo' }

  assert.deepEqual(bridgeRequest(team, { ...hours, extra: 1 }).body, hours)
  assert.throws(() => bridgeRequest(team, { ...hours, from: 9.5 }))
  assert.throws(() => bridgeRequest(team, { ...hours, to: 24 }))
  assert.throws(() => bridgeRequest(team, { ...hours, timeZone: '../x' }))
  assert.equal(readCapabilities({ providers: [], agents: [], schedule: true }).schedule, true)
})
