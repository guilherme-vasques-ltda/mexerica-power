import assert from 'node:assert/strict'
import { test } from 'node:test'

import { botConnectionOptions } from './legacyChoices.ts'
import { creationRuntimes, newBotBinding } from './newBot.ts'

import type { LocalEngine } from './contract'
import type { RuntimeInstance } from '../../types/runtime'

const here = { userId: 'owner', deviceId: 'computer' }
const instanceId = 'saved'
const legacyId = `local_owner_computer_opencode_${instanceId}`
const base = {
  kind: 'local',
  status: 'active',
  createdAt: '',
  label: 'Maritaca AI',
  local: {
    ownerUserId: 'owner',
    deviceId: 'computer',
    deviceLabel: 'Computer',
    online: true,
    signedIn: true,
  },
} as const
const old: RuntimeInstance = { ...base, id: legacyId, provider: 'opencode' }
const separate: RuntimeInstance = { ...old, id: 'local_owner_computer_opencode', label: 'OpenCode' }
const pi: RuntimeInstance = {
  ...base,
  id: 'local_owner_computer_mexerica-engine_engine-fixture',
  provider: 'mexerica-engine',
  label: 'Maritaca AI - Connection 1',
  local: {
    ...base.local,
    engine: { origin: 'embedded', sourceInstanceId: instanceId, version: '1.8.0' },
  },
}
const links = [{ card: 'maritaca' as const, instanceId, runtimeId: legacyId }]
const offer: LocalEngine = {
  build: '1.8.0',
  profiles: [
    {
      instanceId: 'engine-fixture',
      runtimeId: pi.id,
      primary: true,
      imported: true,
      card: 'maritaca',
      kind: 'card',
      label: pi.label,
      model: 'fixture',
      sourceInstanceId: instanceId,
      ready: true,
    },
  ],
}

test('legacy API cards never become OpenCode choices, including before negotiation', () => {
  assert.deepEqual(botConnectionOptions([old, separate], here, undefined, true, undefined).rows, [])
  assert.equal(
    botConnectionOptions([old, pi], here, undefined, true, offer, old.id).waitingForLegacy,
    true,
  )
  assert.deepEqual(botConnectionOptions([old, separate], here, links, false, undefined).rows, [])
  const waiting = botConnectionOptions([old, separate], here, links, true, undefined, old.id)

  assert.deepEqual(waiting.rows, [separate])
  assert.equal(waiting.waitingForLegacy, true)
})

test('an approved legacy choice resolves to the exact confirmed Pi profile', async () => {
  const approved = botConnectionOptions([old, separate, pi], here, links, true, offer, old.id)
  const selection = creationRuntimes(approved.rows, here, true, approved.saved, approved.primary)

  assert.deepEqual(selection.options, [separate, pi])
  assert.deepEqual(selection.candidates, [pi])
  const binding = await newBotBinding(
    'team',
    selection.candidates[0],
    here,
    'fixture',
    async () => pi,
  )

  assert.equal(binding.agentRuntime, 'mexerica-engine')
  assert.equal(binding.runtimeId, pi.id)
  assert.equal((await newBotBinding('team', separate, here)).agentRuntime, 'opencode')
  const notConfirmed = botConnectionOptions([old, separate], here, links, true, offer, old.id)

  assert.deepEqual(
    creationRuntimes(notConfirmed.rows, here, true, notConfirmed.saved).candidates,
    [],
  )
})
