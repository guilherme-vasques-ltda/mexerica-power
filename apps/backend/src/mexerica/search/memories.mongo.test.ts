import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentMemories, teamMemories } from '@/lib/agent/memory-native/store/shared'
import { closeDb, connectDb } from '@/lib/db'

import { searchMemoryList } from './memories'

import type { AgentMemoryRecord, AgentTeamMemory } from '@/lib/agent/memory-native/types'

const id = () => new ObjectId().toHexString()
const teamId = id()
const otherTeam = id()
const ana = id()
const beto = id()
const teams = { $in: [teamId, otherTeam] }

async function clean() {
  await agentMemories().deleteMany({ ownerUserId: { $in: [ana, beto] } })
  await teamMemories().deleteMany({ teamId: teams })
}

async function remember(text: string, patch: Partial<AgentMemoryRecord> = {}) {
  await agentMemories().insertOne({
    _id: new ObjectId(),
    ownerUserId: ana,
    teamId,
    scope: 'personal',
    type: 'fact',
    source: 'save_memory',
    text,
    categories: [],
    conversationId: 'c1',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...patch,
  } as AgentMemoryRecord)
}

async function method(title: string, patch: Partial<AgentTeamMemory> = {}) {
  await teamMemories().insertOne({
    _id: new ObjectId(),
    teamId,
    status: 'active',
    gene: { title, triggerSignals: [], investigationPath: [], traps: [], doNotUseWhen: [] },
    capsules: [],
    createdBy: beto,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...patch,
  } as unknown as AgentTeamMemory)
}

const texts = async (userId: string, query: string, team = teamId) =>
  (await searchMemoryList({ userId, teamId: team }, query)).items
    .map((item) => item.snippet.split('\n')[0]!)
    .sort((a, b) => a.localeCompare(b))

beforeAll(async () => {
  await connectDb()
})
beforeEach(clean)
afterAll(async () => {
  await clean()
  await closeDb()
})

test('finds only what the person already sees in the list of memories', async () => {
  await remember('frete da Ana')
  await remember('frete da Ana em outra equipe', { teamId: otherTeam })
  await remember('frete do Beto', { ownerUserId: beto })
  await remember('frete da equipe', { ownerUserId: beto, scope: 'team' })
  await remember('frete da outra equipe', { ownerUserId: beto, scope: 'team', teamId: otherTeam })
  await remember('frete removido', { disabledAt: new Date() })
  await remember('frete de uma conversa só', { restrictedToSessionId: 'c1' })

  expect(await texts(ana, 'frete')).toEqual(['frete da Ana', 'frete da equipe'])
  expect(await texts(beto, 'frete')).toEqual(['frete da equipe', 'frete do Beto'])
})

test('team methods come only from this team, and a removed one is not found', async () => {
  await method('Recalcular frete')
  await method('Frete rejeitado', { status: 'rejected' })
  await method('Frete alheio', { teamId: otherTeam })
  const { items } = await searchMemoryList({ userId: ana, teamId }, 'frete')

  expect(items.map((item) => [item.scope, item.title])).toEqual([['team', 'Recalcular frete']])
})

test('every word must match, as typed and not as a pattern', async () => {
  await remember('Prazo de entrega: 3 dias')
  await remember('Prazo de troca')

  expect(await texts(ana, 'entrega prazo')).toEqual(['Prazo de entrega: 3 dias'])
  expect(await texts(ana, 'pr.zo')).toEqual([])
})

test('stops at 20 and says there is more', async () => {
  for (let i = 0; i < 21; i += 1) await remember(`frete ${String(i)}`)
  const found = await searchMemoryList({ userId: ana, teamId }, 'frete')

  expect(found.items).toHaveLength(20)
  expect(found.hasMore).toBe(true)
})
