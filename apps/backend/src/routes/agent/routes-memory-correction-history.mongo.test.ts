// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { agentMemories } from '@/lib/agent/memory-native/store'
import * as attribution from '@/lib/agent/memory-slots/attribution-db'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { settings } from '@/mexerica/memory-control/settings'
import { agent } from '@/routes/agent'

import type { AgentConversation } from '@/lib/agent/db'
import type { AgentMemoryRecord } from '@/lib/agent/memory-native/types'
import type { MemoryAttributionEvent } from '@/lib/agent/memory-slots/attribution-types'
import type { MemoryHistoryItem } from '@/lib/agent/memory-slots/types-records'

type HistoryResponse = {
  history: (Omit<MemoryHistoryItem, 'consultationWindow'> & {
    consultations?: { sessionId: string; title: string; at: string; reviewed: boolean }[]
  })[]
}

const user = new ObjectId()
const team = new ObjectId()
const otherTeam = new ObjectId()
const userId = user.toHexString()
const teamId = team.toHexString()
const opened = new Date('2026-01-01')
const readAt = new Date('2026-01-02')
const app = new Hono().route('/agent', agent).onError(errorHandler)
let token: string
const attributionEvents = () => attribution.attributionEvents()

const call = (path: string, method = 'GET', body?: unknown) =>
  app.request(`/agent/${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

const query = `teamId=${teamId}&scope=personal`
const getHistory = (id: string, params = query) => call(`memories/${id}/history?${params}`)
const readHistory = async (id: string) => (await (await getHistory(id)).json()) as HistoryResponse
const manage = async (id: string, body: unknown) =>
  expect((await call(`memories/${id}/manage?${query}`, 'POST', body)).status).toBe(200)
const correct = (id: string, revision: number, text: string) =>
  manage(id, { action: 'correct', revision, text })
const mark = (id: string, revision: number, sessionId: string) =>
  call(`memories/${id}/history/review?${query}`, 'POST', { revision, sessionId })

async function fact(text: string, extra: Partial<AgentMemoryRecord> = {}) {
  const id = new ObjectId()

  await agentMemories().insertOne({
    _id: id,
    ownerUserId: userId,
    teamId,
    scope: 'personal',
    type: 'fact',
    source: 'save_memory',
    conversationId: null,
    text,
    categories: [],
    createdAt: opened,
    updatedAt: opened,
    ...extra,
  })

  return id.toHexString()
}

async function conversation(title: string, extra: Partial<AgentConversation> = {}) {
  const sessionId = crypto.randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId,
    teamId,
    title,
    firstMessage: 'Transcript text stays private',
    messageCount: 2,
    createdAt: opened,
    lastActiveAt: opened,
    generalAccess: 'none',
    metadata: { source: 'app' },
    ...extra,
  })

  return sessionId
}

async function evidence(
  memoryId: string,
  conversationId: string,
  at = readAt,
  extra: Partial<MemoryAttributionEvent> = {},
) {
  await attributionEvents().insertOne({
    v: 1,
    key: crypto.randomUUID(),
    provider: 'native',
    scope: 'personal',
    teamId,
    userId,
    memoryId,
    conversationId,
    turnKey: crypto.randomUUID(),
    lineage: null,
    tier: 'applied',
    signals: [{ signal: 'fetch_log', at, note: 'Evidence text stays private' }],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...extra,
  })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Conversations before a personal correction', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await users().insertOne({
      _id: user,
      name: userId,
      username: userId,
      email: `${userId}@example.invalid`,
      language: 'en',
      avatarURL: '',
      createdAt: opened,
      updatedAt: opened,
    })
    for (const _id of [team, otherTeam]) {
      await teams().insertOne({
        _id,
        name: 'Test',
        avatarUrl: '',
        ownerID: user,
        contactEmails: [],
        createdAt: opened,
        updatedAt: opened,
        members: [{ userId: user, role: 'ADMINISTRATOR', joinedAt: opened }],
      })
    }
    token = await createUserSession(userId)
  })

  afterAll(async () => {
    if (!token) return
    await attributionEvents().deleteMany({ userId })
    await agentMemories().deleteMany({ ownerUserId: userId })
    await agentConversations().deleteMany({ teamId: { $in: [teamId, otherTeam.toHexString()] } })
    await settings().deleteMany({ userId })
    await teams().deleteMany({ _id: { $in: [team, otherTeam] } })
    await users().deleteOne({ _id: user })
    await userSessions().deleteMany({ userId })
    await closeDb()
  })

  test('a real correction sets the cut, separates review progress and ignores weaker evidence', async () => {
    const memory = await fact('30 days')
    const privateWork = await conversation('Private proposal')
    const hidden = await conversation('Other team title', { teamId: otherTeam.toHexString() })
    const guessed = await conversation('Guessed use')
    const recalled = await conversation('Automatic recall')
    const shared = await conversation('Team title', { generalAccess: 'view' })
    const invited = await conversation('Invited title', { participantIds: ['guest'] })

    await evidence(memory, privateWork)
    const latest = new Date('2026-01-03')

    await evidence(memory, privateWork, latest)
    await evidence(memory, shared)
    await evidence(memory, invited)
    await evidence(memory, hidden)
    await evidence(memory, guessed, readAt, {
      signals: [{ signal: 'attribution_judge', at: readAt, verdict: 'applied' }],
    })
    await evidence(memory, recalled, readAt, { signals: [{ signal: 'recall_log', at: readAt }] })
    await manage(memory, { action: 'feedback', revision: 0, feedback: 'useful' })
    expect(await (await getHistory(memory)).json()).toEqual({ history: [] })

    await correct(memory, 1, '15 days')
    const response = await getHistory(memory)
    const first = {
      revision: 1,
      text: '30 days',
      at: opened.toISOString(),
      origin: 'saved',
      consultations: [
        {
          sessionId: privateWork,
          title: 'Private proposal',
          at: latest.toISOString(),
          reviewed: false,
        },
      ],
    }

    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ history: [first] })
    expect((await mark(memory, 1, invited)).status).toBe(404)
    expect((await mark(memory, 1, privateWork)).status).toBe(200)
    expect((await mark(memory, 1, privateWork)).status).toBe(200)
    first.consultations[0]!.reviewed = true
    expect(await (await getHistory(memory)).json()).toEqual({ history: [first] })

    const saved = await agentMemories().findOne({ _id: new ObjectId(memory) })
    const firstCut = saved!.history![0]!.correctedAt!
    const nextRead = new Date(firstCut.getTime() + 1)

    // A signal recorded exactly at the boundary is ambiguous.
    await evidence(memory, guessed, firstCut)
    await evidence(memory, privateWork, nextRead)
    await Bun.sleep(5)
    await correct(memory, 2, '10 days')
    const { history } = await readHistory(memory)

    expect(history).toEqual([
      {
        revision: 2,
        text: '15 days',
        origin: 'human',
        at: saved!.updatedAt.toISOString(),
        consultations: [
          {
            sessionId: privateWork,
            title: 'Private proposal',
            at: nextRead.toISOString(),
            reviewed: false,
          },
        ],
      },
      first,
    ])
  })

  test('pause, share, change team and delete remove the pointer on the next authorized read', async () => {
    const memory = await fact('Fallback is manual')
    const sessionId = await conversation('Runbook')
    const pref = `memory-settings?teamId=${teamId}`

    await evidence(memory, sessionId)
    await correct(memory, 0, 'Fallback is queued')
    const noPointers = async () =>
      expect((await readHistory(memory)).history[0]).not.toHaveProperty('consultations')

    expect((await call(pref, 'PUT', { revision: 0, paused: true })).status).toBe(200)
    await noPointers()
    expect((await mark(memory, 0, sessionId)).status).toBe(404)
    expect((await call(pref, 'PUT', { revision: 1, paused: false })).status).toBe(200)
    expect(
      (await getHistory(memory, `teamId=${otherTeam.toHexString()}&scope=personal`)).status,
    ).toBe(404)
    await agentConversations().updateOne({ sessionId }, { $set: { generalAccess: 'view' } })
    await noPointers()
    expect((await mark(memory, 0, sessionId)).status).toBe(404)
    await agentConversations().deleteOne({ sessionId })
    await noPointers()
    expect((await mark(memory, 0, sessionId)).status).toBe(404)
    await manage(memory, { action: 'forget', revision: 1 })
    expect((await getHistory(memory)).status).toBe(404)
    expect(await attributionEvents().countDocuments({ memoryId: memory })).toBe(0)
  })

  test('old history cannot serve as the start of a verified consultation window', async () => {
    const memory = await fact('Call on Tuesday', {
      revision: 4,
      history: [{ revision: 3, text: 'Call on Monday', at: opened, origin: 'saved' }],
    })
    const sessionId = await conversation('Old proposal')

    await evidence(memory, sessionId)
    await correct(memory, 4, 'Call on Wednesday')
    expect((await readHistory(memory)).history).toEqual([
      { revision: 4, text: 'Call on Tuesday', at: opened.toISOString(), origin: 'saved' },
      { revision: 3, text: 'Call on Monday', at: opened.toISOString(), origin: 'saved' },
    ])
  })

  test('an unavailable consultation read leaves version history and can be retried', async () => {
    const memory = await fact('Send on Thursday')
    const sessionId = await conversation('Thursday delivery')

    await evidence(memory, sessionId)
    await correct(memory, 0, 'Send on Friday')
    const failure = spyOn(attribution, 'attributionEvents').mockImplementationOnce(() => {
      throw new Error('Test consultation storage failure')
    })

    try {
      const response = await getHistory(memory)

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({
        history: [
          { revision: 0, text: 'Send on Thursday', at: opened.toISOString(), origin: 'saved' },
        ],
        consultationsUnavailable: true,
      })
    } finally {
      failure.mockRestore()
    }
    expect((await readHistory(memory)).history[0]?.consultations?.[0]?.title).toBe(
      'Thursday delivery',
    )
  })

  test('a consultation lookup that stalls reaches the same retryable state', async () => {
    const memory = await fact('Return by July')
    const sessionId = await conversation('Return schedule')

    await evidence(memory, sessionId)
    await correct(memory, 0, 'Return by August')
    const collection = attributionEvents()
    const cursor = collection.aggregate([])
    const toArray = spyOn(cursor, 'toArray').mockImplementationOnce(
      () =>
        new Promise<never>(() => {
          // Simulate an unresponsive database.
        }),
    )
    const aggregate = spyOn(collection, 'aggregate').mockReturnValueOnce(cursor)
    const useStalled = spyOn(attribution, 'attributionEvents').mockReturnValueOnce(collection)

    try {
      const response = await getHistory(memory)

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({
        history: [
          { revision: 0, text: 'Return by July', at: opened.toISOString(), origin: 'saved' },
        ],
        consultationsUnavailable: true,
      })
    } finally {
      toArray.mockRestore()
      aggregate.mockRestore()
      useStalled.mockRestore()
    }
  })
})
