import assert from 'node:assert/strict'
import { test } from 'node:test'

import { creationRuntimes, newBotBinding } from './newBot.ts'

import type { RuntimeInstance } from '../../types/runtime.ts'

const owner = { userId: 'owner', deviceId: 'mac' }
const local = {
  ownerUserId: owner.userId,
  deviceId: owner.deviceId,
  deviceLabel: 'Computer',
  online: true,
  signedIn: true,
}
const cardLocal = {
  ...local,
  instanceId: 'card',
  engine: { origin: 'external' as const, version: '2' },
}
const card: RuntimeInstance = {
  id: 'local_owner_mac_opencode_card',
  label: 'Work',
  provider: 'opencode',
  kind: 'local',
  createdAt: '',
  status: 'active',
  local: cardLocal,
}
const profile = {
  ...local,
  instanceId: 'engine-profile',
  engine: { origin: 'embedded' as const, version: '1' },
}
const direct: RuntimeInstance = {
  ...card,
  provider: 'mexerica-engine',
  id: 'local_owner_mac_mexerica-engine_engine-profile',
  label: 'Studio',
  local: profile,
}
const linked: RuntimeInstance = {
  ...direct,
  id: 'local_owner_mac_mexerica-engine_engine-linked',
  local: {
    ...profile,
    instanceId: 'engine-linked',
    engine: { ...profile.engine, sourceInstanceId: 'card' },
  },
}

test('only a new Bot uses engine profiles, with no substitute for a saved profile', () => {
  const all = [direct, card, linked]

  assert.deepEqual(creationRuntimes(all, owner, false, direct.id), {
    options: [card],
    candidates: [],
  })
  assert.deepEqual(creationRuntimes(all, owner, false, card.id).candidates, [card])
  assert.deepEqual(creationRuntimes(all, owner, true, card.id).candidates, [card])
  assert.deepEqual(creationRuntimes(all, owner, true).candidates, [direct, card])
  assert.deepEqual(creationRuntimes(all, owner, true, linked.id).candidates, [linked])
  assert.deepEqual(creationRuntimes([card], owner, true, direct.id).candidates, [])
  assert.deepEqual(creationRuntimes(all, null, true, direct.id).candidates, [])
  assert.deepEqual(creationRuntimes(all, { ...owner, userId: 'other' }, true).candidates, [card])
})

const skip = async () => assert.fail('Unexpected engine lookup')

test('subscriptions, legacy, other computers and shared profiles skip the host lookup', async () => {
  const rows: RuntimeInstance[] = [
    { ...card, provider: 'claude-code' },
    { ...card, provider: 'pi' },
    { ...card, local },
    { ...card, kind: 'managed' },
    { ...card, local: { ...cardLocal, deviceId: 'other' } },
    { ...card, local: { ...cardLocal, shared: { level: 'full' } } },
    { ...card, local: { ...cardLocal, box: { provider: 'k8s' } } },
  ]

  for (const row of rows) {
    const result = await newBotBinding('team', row, owner, undefined, skip)

    assert.equal(result.agentRuntime, row.provider)
    assert.equal(result.runtimeId, row.id)
  }
})

test('the host decides on the exact model and leaves unsupported or manual choices alone', async () => {
  const resolve = async (team: string, id: string, model?: string) => {
    assert.equal(team, 'team')
    assert.equal(id, card.id)

    return model === 'mexerica-ai/chosen' ? linked : null
  }

  for (const model of [undefined, 'manual', 'free']) {
    assert.equal((await newBotBinding('team', card, owner, model, resolve)).runtimeId, card.id)
  }
  assert.deepEqual(await newBotBinding('team', card, owner, 'mexerica-ai/chosen', resolve), {
    agentRuntime: 'mexerica-engine',
    runtimeId: linked.id,
    runtimeLabel: 'Studio',
  })
})

test('a direct connection requires the same live profile and cannot fall back to another one', async () => {
  const bind = (target: RuntimeInstance | null) =>
    newBotBinding('team', direct, owner, undefined, async () => target)

  assert.equal((await bind(direct)).runtimeId, direct.id)
  await assert.rejects(bind(null))
  await assert.rejects(bind(linked))
  await assert.rejects(bind(card))
  await assert.rejects(bind({ ...direct, local: { ...profile, deviceId: 'other' } }))
  await assert.rejects(bind({ ...direct, local: { ...profile, signedIn: false } }))
  await assert.rejects(bind({ ...direct, local: { ...profile, online: false } }))
  await assert.rejects(newBotBinding('team', card, owner, undefined, async () => direct))
  await assert.rejects(
    newBotBinding('team', card, owner, undefined, async () => {
      throw new Error('host offline')
    }),
    /host offline/u,
  )
})
