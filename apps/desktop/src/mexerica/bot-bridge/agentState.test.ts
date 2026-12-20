import assert from 'node:assert/strict'
import { test } from 'node:test'

import { agentHint, agentStateText, agentStateTone } from './agentState.ts'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'

const channel = '33333333-3333-4333-8333-333333333333'
const link = (extra: Partial<BridgeLink> = {}, waiting = false): BridgeLink => ({
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Mexerica Powers',
  account: 'Capy',
  provider: 'Capy',
  activation: 'manual',
  providerId: 'capy',
  agent: { reading: false },
  conversations: [{ channel, kind: 'direct', waiting }],
  ...extra,
})

test('a Captain chat says in plain words where it stands', () => {
  assert.equal(agentStateText(link(), channel), 'Connected to Capy')
  assert.equal(agentStateText(link({}, true), channel), 'Sending to Capy…')
  assert.equal(
    agentStateText(link({ agent: { reading: true } }), channel),
    'Mexerica Powers answers here',
  )
  assert.equal(
    agentStateText(link({ agent: { reading: false, failed: 'unauthorized' } }), channel),
    'Capy did not accept the key. Paste a new key.',
  )
  assert.equal(
    agentStateText(
      link({ providerId: 'devin', name: 'Devin', agent: { reading: false, failed: 'rejected' } }),
      channel,
    ),
    'Devin refused the last message. Start a new chat.',
  )
  assert.equal(agentStateTone(link({ agent: { reading: false, failed: 'rejected' } })), 'warning')
  assert.equal(agentStateTone(link()), 'running')
  assert.equal(
    agentStateText(link({ agent: { reading: true, stopped: true } }), channel),
    'The Captain stopped with an error in Capy. Change its model in Capy, then write again.',
  )
  assert.equal(
    agentStateText(
      link({ providerId: 'devin', name: 'Devin', agent: { reading: false, stopped: true } }),
      channel,
    ),
    'Devin stopped with an error. Open the session in Devin to see why, then start a new chat.',
  )
  assert.equal(agentStateTone(link({ agent: { reading: false, stopped: true } })), 'warning')
  assert.equal(
    agentHint(link()),
    'What you write goes to Mexerica Powers in Capy, and the answer comes back here.',
  )
})
