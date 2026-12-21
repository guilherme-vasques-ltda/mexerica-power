import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  creationRuntimes,
  newBotBinding,
  preferredBotRuntimes,
  teamDefaultBotRuntime,
} from './newBot.ts'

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
  assert.deepEqual(creationRuntimes([direct, card], owner, true, direct.id).options, [direct, card])
  assert.deepEqual(creationRuntimes([card], owner, true, direct.id).candidates, [])
  assert.deepEqual(creationRuntimes(all, null, true, direct.id).candidates, [])
  assert.deepEqual(creationRuntimes(all, { ...owner, userId: 'other' }, true).candidates, [card])
})

test('another connection remains an explicit option without silently replacing a pinned profile', () => {
  const alternate = { ...direct, id: 'local_owner_mac_mexerica-engine_engine-alternate' }
  const { options, candidates } = creationRuntimes([alternate, card], owner, true, direct.id)

  assert.deepEqual(options, [alternate, card])
  assert.deepEqual(candidates, [])
  assert.deepEqual(creationRuntimes([direct, alternate], owner, true, alternate.id).candidates, [
    alternate,
  ])
})

test('a team default only chooses a live Bot connection when no other connection was picked', () => {
  const ready = {
    ...direct,
    local: {
      ...profile,
      engine: { ...profile.engine, model: 'team-model', kind: 'card' as const },
    },
  }
  const primary = new Set([ready.id])
  const find = (rows: RuntimeInstance[], saved?: string) =>
    teamDefaultBotRuntime(
      creationRuntimes(rows, owner, true, saved, primary).candidates,
      ready.id,
      primary,
    )

  assert.equal(find([card, ready]), ready)
  assert.equal(find([card, ready], card.id), undefined)
  assert.equal(find([card]), undefined)
  assert.equal(
    find([card, { ...ready, deletion: { requestedAt: 'fixture' } } as RuntimeInstance]),
    undefined,
  )
  assert.equal(find([card, { ...ready, local: { ...ready.local, online: false } }]), undefined)
  assert.equal(
    find([card, { ...ready, local: { ...ready.local, probeError: 'fixture' } }]),
    undefined,
  )
  assert.equal(teamDefaultBotRuntime([ready], ready.id, new Set()), undefined)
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

test('an explicitly selected external program stays separate even with a managed model name', async () => {
  for (const model of [undefined, 'manual', 'free', 'mexerica-ai/chosen']) {
    assert.equal((await newBotBinding('team', card, owner, model, skip)).runtimeId, card.id)
  }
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
  await assert.rejects(
    newBotBinding('team', direct, owner, undefined, async () => {
      throw new Error('host offline')
    }),
    /host offline/u,
  )
})

const vpsProfile = {
  ...profile,
  instanceId: 'engine-3307636b-f4fc-4606-88ea-978f32713d56',
  deviceId: 'server',
  engine: { ...profile.engine, model: 'chosen', vps: true as const, kind: 'card' as const },
}
const vps: RuntimeInstance = {
  ...direct,
  id: 'local_owner_server_mexerica-engine_' + vpsProfile.instanceId,
  local: vpsProfile,
}

test('a personal VPS is a manual Bot choice, never selected automatically or for a task', () => {
  for (const saved of [undefined, vps.id, card.id, direct.id]) {
    const { options, candidates } = creationRuntimes([vps, direct, card], owner, true, saved)

    assert.ok(options.includes(vps))
    assert.ok(!candidates.includes(vps))
  }
  assert.deepEqual(creationRuntimes([vps], owner, false).options, [])
  assert.deepEqual(creationRuntimes([vps], null, true).options, [])
  assert.deepEqual(creationRuntimes([vps], { ...owner, userId: 'other' }, true).options, [])
})

test('recheck the exact VPS, owner and model before creating a Bot', async () => {
  const active = await newBotBinding('team', vps, owner, 'chosen', async (team, id, model) => {
    assert.deepEqual([team, id, model], ['team', vps.id, 'chosen'])

    return vps
  })

  assert.equal(active.runtimeId, vps.id)
  await assert.rejects(newBotBinding('team', vps, owner, 'other', async () => vps))
  await assert.rejects(newBotBinding('team', vps, owner, undefined, async () => vps))
  await assert.rejects(newBotBinding('team', vps, owner, 'chosen', async () => direct))
  await assert.rejects(newBotBinding('team', vps, owner, 'chosen', async () => null))
  for (const local of [
    { ...vpsProfile, deviceId: 'another' },
    { ...vpsProfile, ownerUserId: 'another' },
    { ...vpsProfile, box: { provider: 'k8s' as const } },
    { ...vpsProfile, shared: { level: 'full' as const } },
    { ...vpsProfile, online: false },
    { ...vpsProfile, signedIn: null },
    { ...vpsProfile, probeError: 'again' },
    { ...vpsProfile, engine: { ...vpsProfile.engine, profileMissing: true as const } },
    { ...vpsProfile, engine: { ...vpsProfile.engine, vps: undefined } },
  ]) {
    const row = { ...vps, local }

    assert.deepEqual(creationRuntimes([row], owner, true).options, [])
    await assert.rejects(newBotBinding('team', vps, owner, 'chosen', async () => row))
  }
  const changed = { ...vpsProfile.engine, model: 'other' }

  await assert.rejects(
    newBotBinding('team', vps, owner, 'chosen', async () => ({
      ...vps,
      local: { ...vpsProfile, engine: changed },
    })),
  )
})

test('new local Bots prefer Pi, while an explicit separate runtime stays selected', () => {
  assert.deepEqual(preferredBotRuntimes([card, direct], undefined, owner), [direct])
  assert.deepEqual(preferredBotRuntimes([card, direct], card.id, owner), [card, direct])
  assert.deepEqual(preferredBotRuntimes([card, direct], undefined, null), [card, direct])
})
