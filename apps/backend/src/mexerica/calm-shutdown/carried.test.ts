import { beforeEach, expect, test } from 'bun:test'

import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { RUNTIME_HANDOFFS_KEY } from '@/lib/claude-code-preview/runtime-handoff-store'
import { replicaId } from '@/lib/redis'
import { useRedis } from '@/lib/test/doubles/redis'

import { forgetCarriedTurns, offerTurnsOfDeadServers, recordCarriedTurns } from './carried'

import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

const hashes = new Map<string, Map<string, string>>()
const keys = new Set<string>()
let unreadable = false
let holder = replicaId
const hash = (key: string) => {
  const found = hashes.get(key) ?? new Map<string, string>()

  hashes.set(key, found)

  return found
}

useRedis({
  redisEnabled: () => true,
  withRedis: (op) =>
    op({
      get: () => Promise.resolve(holder),
      set: (key: string) => Promise.resolve(keys.add(key) && 'OK'),
      exists: (key: string) => Promise.resolve(unreadable ? null : Number(keys.has(key))),
      hgetall: (key: string) => Promise.resolve(Object.fromEntries(hash(key))),
      hset: (key: string, field: string | Record<string, string>, value?: string) => {
        const fields = typeof field === 'string' ? { [field]: value! } : field

        for (const [name, content] of Object.entries(fields)) hash(key).set(name, content)

        return Promise.resolve(1)
      },
      eval: (_script: string, _count: number, key: string, field: string, value: string) =>
        Promise.resolve(Number(hash(key).get(field) === value && hash(key).delete(field))),
    } as never),
})

const CARRIED = 'mexerica:agent:carried-turns'
const offered = () => [...hash(RUNTIME_HANDOFFS_KEY).keys()]
const carry = (handoffAdoptionId?: string) =>
  sessionsByConversation.set('team:chat', {
    teamId: 'team',
    conversationId: 'chat',
    userId: 'actor',
    conversationOwnerUserId: 'owner',
    locale: 'pt-BR',
    turnKey: 'turn',
    handoffAdoptionId,
    endpoint: { url: 'wss://runtime.invalid/acp' },
  } as TeamSession)
/** The same record as this server writes, by another one. */
const carriedBy = (server: string) => {
  const mine = JSON.parse(hash(CARRIED).get('team:chat')!) as object

  hash(CARRIED).set('team:chat', JSON.stringify({ ...mine, server }))
}

beforeEach(async () => {
  unreadable = false
  sessionsByConversation.clear()
  await forgetCarriedTurns()
  hashes.clear()
  keys.clear()
})

test('a turn carried by a server that died is offered to another one, once', async () => {
  carry('adoption')
  await recordCarriedTurns()
  carriedBy('dead')

  await offerTurnsOfDeadServers()
  expect(JSON.parse(hash(RUNTIME_HANDOFFS_KEY).get('team:chat')!)).toMatchObject({
    turnKey: 'turn',
    ownerUserId: 'owner',
    actorUserId: 'actor',
    previousAdoptionId: 'adoption',
  })
  hash(RUNTIME_HANDOFFS_KEY).clear()
  await offerTurnsOfDeadServers()
  expect(offered()).toEqual([])
})

test('a turn stays with a server that is alive, or whose state cannot be read', async () => {
  carry('adoption')
  await recordCarriedTurns()
  await offerTurnsOfDeadServers()
  expect(offered()).toEqual([])

  carriedBy('other')
  unreadable = true
  await offerTurnsOfDeadServers()
  unreadable = false
  keys.add('mexerica:agent:carrier-alive:other')
  await offerTurnsOfDeadServers()
  expect(offered()).toEqual([])
})

test('a server started again under the same name offers what its earlier process carried', async () => {
  carry('adoption')
  await recordCarriedTurns()
  const left = hash(CARRIED).get('team:chat')!

  await forgetCarriedTurns()
  sessionsByConversation.clear()
  hash(CARRIED).set('team:chat', left)
  expect(left).toContain(replicaId)

  await recordCarriedTurns()
  await offerTurnsOfDeadServers()
  expect(offered()).toEqual(['team:chat'])
})

test('a running turn cut from its prompt is carried by the server that took the session last', async () => {
  carry()
  Object.assign(sessionsByConversation.get('team:chat')!, {
    openabSessionId: 'sess',
    runtimeThreadStatus: 'active',
  })
  holder = 'other'
  await recordCarriedTurns()
  expect(hash(CARRIED).size).toBe(0)

  holder = replicaId
  await recordCarriedTurns()
  expect(hash(CARRIED).size).toBe(1)
})

test('a turn that ended leaves no record, and one another server took keeps theirs', async () => {
  carry('adoption')
  await recordCarriedTurns()
  carry()
  await recordCarriedTurns()
  expect(hash(CARRIED).size).toBe(0)

  carry('again')
  await recordCarriedTurns()
  carriedBy('other')
  await forgetCarriedTurns()
  expect(hash(CARRIED).size).toBe(1)
})
