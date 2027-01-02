import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  agentName,
  agentTier,
  defaultAgent,
  isThisComputer,
  listedAgents,
  newChatAgent,
  pausedBoxAgent,
  unavailable,
  usable,
} from './agentName.ts'

const me = { userId: 'u1', deviceId: 'mac' }
const here = {
  id: 'local_u1_mac',
  label: 'MacBook · Claude Code',
  local: { ownerUserId: 'u1', deviceId: 'mac', deviceLabel: 'MacBook', signedIn: true },
}
const hereCodex = { ...here, id: 'local_u1_mac_codex', label: 'MacBook · Codex' }
const studio = {
  id: 'local_u1_studio',
  label: 'Studio · Claude Code',
  local: { ownerUserId: 'u1', deviceId: 'studio', deviceLabel: 'Studio', signedIn: true },
}
const managed = { id: 'rt-1', label: 'Team Claude' }

test('this computer is Local, my other computers are Remote, team agents are Cloud', () => {
  assert.equal(agentTier(here, me), 'local')
  assert.equal(agentTier(studio, me), 'remote')
  assert.equal(agentTier(managed, me), 'cloud')
  assert.equal(agentTier(here, null), 'remote')
  // Known by id alone, before the catalog says whose computer it is.
  for (const provider of ['codex', 'grok', 'opencode', 'antigravity'])
    assert.equal(agentTier({ id: `local_u1_mac_${provider}`, label: '' }, me), 'local')
})

test('every agent goes by its own label', () => {
  assert.equal(agentName(here, me), 'MacBook · Claude Code')
  assert.equal(agentName(studio, me), 'Studio · Claude Code')
  assert.equal(agentName(managed, me), 'Team Claude')
  assert.equal(
    agentName({ id: 'local_u1_studio_codex', label: 'Studio · Codex' }, me),
    'Studio · Codex',
  )
})

test('a new conversation starts on the nearest usable agent, quota breaking ties', () => {
  const cloud = { ...managed, status: 'active' as const }
  const local = { ...here, status: 'active' as const }
  const remote = { ...studio, status: 'active' as const }
  const used = new Map([
    ['rt-1', 80],
    ['local_u1_mac', 40],
  ])

  // This computer comes first, however much quota the others have left.
  assert.equal(defaultAgent([cloud, remote, local], me)?.id, 'local_u1_mac')
  assert.equal(
    defaultAgent([cloud, remote, local], me, (agent) => used.get(agent.id))?.id,
    'local_u1_mac',
  )
  // Among the rest, the most quota left.
  assert.equal(
    defaultAgent([cloud, remote], me, (agent) => used.get(agent.id))?.id,
    'local_u1_studio',
  )
  assert.equal(
    defaultAgent([{ ...local, local: { ...local.local, signedIn: false } }], me),
    undefined,
  )
  assert.equal(defaultAgent([{ ...cloud, status: 'disabled' as const }], me), undefined)
})

test('one rule decides what the picker lists and what a new conversation starts on', () => {
  const ready = { id: 'a', label: 'Ready', status: 'active' as const }
  const starting = { ...ready, id: 'b', notReady: true }
  const disabled = { ...ready, id: 'c', status: 'disabled' as const }
  const signedIn = { ...here, status: 'active' as const }
  const signedOut = { ...signedIn, id: 'd', local: { ...here.local, signedIn: false } }

  // Signed out is listed, greyed out; disabled and not-ready are not listed at all.
  assert.deepEqual(listedAgents([ready, starting, disabled, signedIn, signedOut]), [
    ready,
    signedIn,
    signedOut,
  ])
  assert.deepEqual(listedAgents([starting, disabled]), [])
  assert.equal(unavailable(signedOut), 'Signed out')
  assert.equal(usable(signedOut), false)
  // A not-ready agent is never the default, however much quota it has left.
  assert.equal(defaultAgent([starting, ready], me, (agent) => (agent.id === 'b' ? 0 : 90))?.id, 'a')
  assert.equal(usable(starting), false)
})

test('an offline computer is never the default, though its unread quota looks emptiest', () => {
  // A fresh sign-in leaves the old device record of the same computer listed, offline.
  const offline = {
    ...here,
    id: 'local_u1_old',
    status: 'active' as const,
    local: { ...here.local, deviceId: 'old', online: false },
  }
  const online = { ...here, status: 'active' as const, local: { ...here.local, online: true } }

  assert.equal(usable(offline), false)
  assert.equal(unavailable(offline), 'Offline')
  // Listed, so the picker can show it greyed out.
  assert.deepEqual(listedAgents([offline]), [offline])
  assert.equal(
    defaultAgent([offline, online], me, (agent) => (agent.id === online.id ? 40 : undefined))?.id,
    online.id,
  )
})

test('an AI someone connected comes before OpenCode on its free models, whatever the order', () => {
  const on = (id: string, provider: string, signedInBy?: { userId: string; at: string }) => ({
    ...here,
    id,
    provider,
    status: 'active' as const,
    local: { ...here.local, deviceId: 'cloud', online: true, signedIn: true, signedInBy },
  })
  const by = { userId: 'u1', at: '2030-01-01T00:00:00.000Z' }
  const free = on('free', 'opencode')

  for (const own of [on('pi', 'pi'), on('added', 'opencode', by)]) {
    assert.equal(defaultAgent([free, own], me)?.id, own.id)
    assert.equal(defaultAgent([own, free], me, (agent) => (agent === own ? 90 : 0))?.id, own.id)
  }
  assert.equal(defaultAgent([free], me)?.id, 'free')
})

test('new chats pick: last used, then Claude Code here, other agents here, any other', () => {
  const claude = { ...here, provider: 'claude-code', status: 'active' as const }
  const codex = { ...hereCodex, provider: 'codex', status: 'active' as const }
  const remote = { ...studio, provider: 'claude-code', status: 'active' as const }
  const cloud = { ...managed, provider: 'claude-code', status: 'active' as const }
  const all = [cloud, remote, codex, claude]

  assert.equal(newChatAgent(all, 'rt-1', me)?.id, 'rt-1')
  assert.equal(newChatAgent(all, undefined, me)?.id, 'local_u1_mac')
  assert.equal(newChatAgent([cloud, remote, codex], undefined, me)?.id, 'local_u1_mac_codex')
  // Any other: quota decides, then list order.
  assert.equal(newChatAgent([cloud, remote], undefined, me)?.id, 'rt-1')
  // The last pick stands only while it can run: offline, disabled or gone, it is passed over.
  const disabled = { ...cloud, id: 'rt-9', status: 'disabled' as const }
  const offline = { ...remote, local: { ...remote.local, online: false } }

  assert.equal(newChatAgent([disabled, ...all], 'rt-9', me)?.id, 'local_u1_mac')
  assert.equal(newChatAgent([offline, cloud], 'local_u1_studio', me)?.id, 'rt-1')
  assert.equal(newChatAgent(all, 'deleted-id', me)?.id, 'local_u1_mac')
  assert.equal(newChatAgent([], 'rt-1', me), undefined)
})

test('a paused Box starts a new chat when it was picked, or when nothing else is on', () => {
  const box = {
    ...studio,
    id: 'local_u1_box',
    status: 'active' as const,
    local: {
      ...studio.local,
      deviceId: 'box',
      online: false,
      signedIn: true,
      box: { provider: 'instabox' as const },
    },
  }
  const other = { ...box, id: 'local_u1_box2' }
  const cloud = { ...managed, status: 'active' as const }
  const mac = { ...box, id: 'local_u1_away', local: { ...box.local, box: undefined } }
  const signedOut = { ...box, local: { ...box.local, signedIn: false } }

  assert.equal(pausedBoxAgent([box, other], other.id)?.id, other.id)
  assert.equal(pausedBoxAgent([cloud, box], box.id)?.id, box.id)
  assert.equal(pausedBoxAgent([box], undefined)?.id, box.id)
  // What is on is used before waking a Box nobody picked.
  assert.equal(pausedBoxAgent([cloud, box], undefined), undefined)
  // Someone's own computer does not wake, and a signed-out agent could not answer.
  assert.equal(pausedBoxAgent([mac], mac.id), undefined)
  assert.equal(pausedBoxAgent([signedOut], signedOut.id), undefined)
})

test('the agent connected from the home composer is picked as soon as it lists', () => {
  // Before setup: nothing to run. Setup signs in Claude Code here, and this
  // computer's agent lists (first as the desktop's own pending entry).
  const connected = { ...here, provider: 'claude-code', status: 'active' as const, starting: true }
  const signedOut = { ...connected, local: { ...here.local, signedIn: false } }

  assert.equal(newChatAgent([], undefined, me), undefined)
  assert.equal(newChatAgent([signedOut], undefined, me), undefined)
  assert.equal(newChatAgent([connected], undefined, me)?.id, 'local_u1_mac')
})

test('one machine signed in with two accounts is this computer only for the account signed in here', () => {
  const here = { userId: 'me', deviceId: 'mac' }

  assert.equal(isThisComputer(here, { userId: 'me', deviceId: 'mac' }), true)
  assert.equal(isThisComputer(here, { userId: 'my-other-account', deviceId: 'mac' }), false)
  assert.equal(isThisComputer(here, { userId: 'me', deviceId: 'studio' }), false)
  assert.equal(isThisComputer(here, { deviceId: 'mac' }), false)
  assert.equal(isThisComputer(null, { userId: 'me', deviceId: 'mac' }), false)
})
