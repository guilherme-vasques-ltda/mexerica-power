import { randomUUID } from 'node:crypto'

import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { projects } from '@/mexerica/projects/store'

import { createMexericaVoiceRoutes } from '../routes'
import { memoryDeps } from '../test-doubles'

import {
  handOverVoiceRequest,
  readVoiceRequests,
  removeVoiceRequests,
  voiceRequests,
} from './call-requests'

const signer = new ObjectId().toHexString()
const guest = new ObjectId().toHexString()

useIdentity({
  authenticateToken: async (token) =>
    token === 'voice-owner'
      ? { user: { id: signer }, sessionId: 'fixture' }
      : token === 'voice-guest'
        ? { user: { id: guest }, sessionId: 'guest' }
        : null,
  getTeamMembership: async () => ({ role: 'member' }) as never,
})

const parts = (text: string) => [{ type: 'text', text }]

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'call receipts stay private and a result needs the exact saved answer',
  async () => {
    await connectDb()
    const userId = new ObjectId().toHexString()
    const teamId = new ObjectId().toHexString()
    const sessionId = randomUUID()
    const projectId = randomUUID()
    const call = { userId, teamId, sessionId, projectId, id: randomUUID() }
    const phrase = 'Confira o estoque'
    const ids: { id: string; streamId: string }[] = []
    const record = (queued = false, text = phrase) =>
      handOverVoiceRequest(call, text, async (id, streamId) => {
        ids.push({ id, streamId })

        return { id, ...(queued && { queued: true as const }) }
      })

    try {
      const now = new Date()

      await agentConversations().insertOne({
        userId,
        teamId,
        sessionId,
        mexericaProjectId: projectId,
        title: 'Loja',
        firstMessage: '',
        messageCount: 0,
        createdAt: now,
        lastActiveAt: now,
      })
      await record(true)
      await record()
      await record()
      await handOverVoiceRequest(call, 'Gerar o relatório', async () => null)
      expect(new Set(ids.map(({ id }) => id)).size).toBe(3)
      const [first, second, third] = ids as [
        (typeof ids)[number],
        (typeof ids)[number],
        (typeof ids)[number],
      ]

      const message = { sessionId, userId, createdAt: now, updatedAt: now }

      await agentMessages().insertMany([
        { ...message, messageId: second.id, index: 0, role: 'user', parts: parts(phrase) },
        {
          ...message,
          messageId: randomUUID(),
          index: 1,
          role: 'assistant',
          parts: parts('Vou fazer.'),
        },
        { ...message, messageId: third.id, index: 2, role: 'user', parts: parts(phrase) },
        {
          ...message,
          messageId: third.streamId,
          index: 3,
          role: 'assistant',
          parts: parts('Tem 8 caixas.'),
        },
      ])
      const rows = await readVoiceRequests(call, new Date())
      const state = (id: string) => rows.find((row) => row.id === id)

      expect(state(first.id)).toMatchObject({ state: 'queued', preview: phrase })
      expect(state(second.id)).toMatchObject({ state: 'received' })
      expect(state(second.id)).not.toHaveProperty('answer')
      expect(state(third.id)).toMatchObject({
        state: 'result',
        answer: 'Tem 8 caixas.',
        messageId: third.streamId,
      })
      expect(rows.find(({ preview }) => preview === 'Gerar o relatório')).toMatchObject({
        state: 'failed',
      })
      expect(await readVoiceRequests({ ...call, userId: randomUUID() }, new Date())).toEqual([])
      expect(await readVoiceRequests({ ...call, teamId: randomUUID() }, new Date())).toEqual([])
      expect(await readVoiceRequests({ ...call, projectId: randomUUID() }, new Date())).toEqual([])
      expect(await readVoiceRequests(call, new Date(Date.now() + 31 * 86_400_000))).toEqual([])
      expect(await voiceRequests().countDocuments({ userId })).toBe(4)

      await agentMessages().updateOne(
        { messageId: second.id, userId },
        { $set: { moderationRemovedAt: now } },
      )
      expect((await readVoiceRequests(call, new Date())).some(({ id }) => id === second.id)).toBe(
        false,
      )
      await agentMessages().deleteOne({ messageId: second.id, userId })
      await agentConversations().updateOne(
        { sessionId, userId },
        { $addToSet: { moderatedMessageIds: second.id } },
      )
      expect((await readVoiceRequests(call, new Date())).some(({ id }) => id === second.id)).toBe(
        false,
      )
      await agentConversations().deleteOne({ sessionId, userId })
      expect(await readVoiceRequests(call, new Date())).toEqual([])
      await removeVoiceRequests(call)
      expect(await voiceRequests().countDocuments({ userId })).toBe(0)
      expect(await agentMessages().countDocuments({ userId })).toBe(3)
    } finally {
      await agentConversations().deleteMany({ userId })
      await voiceRequests().deleteMany({ userId })
      await agentMessages().deleteMany({ userId })
      await closeDb()
    }
  },
)

test('a failed receipt write does not change an accepted hand-over', async () => {
  let sends = 0
  const sent = await handOverVoiceRequest(
    { id: 'call', userId: 'speaker', sessionId: 'fixture' },
    'Confira o estoque',
    async (id) => {
      sends++

      return { id, queued: true }
    },
  )

  expect(sent).toMatchObject({ queued: true })
  expect(sends).toBe(1)
})

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'the read and deletion routes recheck the team, signer and project',
  async () => {
    await connectDb()
    const teamId = new ObjectId().toHexString()
    const projectId = randomUUID()
    const sessionId = randomUUID()
    const now = new Date()
    const call = { id: randomUUID(), userId: signer, teamId, sessionId, projectId }
    const app = createMexericaVoiceRoutes(
      {
        enabled: true,
        realtime: true,
        tts: false,
        stt: false,
        requests: true,
        maxCallSeconds: 300,
        silenceSeconds: 60,
        silenceMaxSeconds: 300,
        maxCalls: 1,
        maxCallsPerPerson: 1,
      },
      memoryDeps(),
    ).onError(errorHandler)
    const request = (method: string, token = 'voice-owner', team = teamId) =>
      app.request(`/relay/requests/${sessionId}?teamId=${team}`, {
        method,
        headers: { Authorization: `Bearer ${token}` },
      })

    try {
      await projects().insertOne({
        _id: projectId,
        teamId,
        createdBy: guest,
        name: 'Loja',
        visibility: 'members',
        memberIds: [signer],
        createdAt: now,
        updatedAt: now,
        folder: 'loja',
        repos: [],
        instructions: '',
        revision: 1,
      })
      await agentConversations().insertOne({
        teamId,
        sessionId,
        userId: signer,
        mexericaProjectId: projectId,
        title: 'Loja',
        firstMessage: '',
        messageCount: 0,
        createdAt: now,
        lastActiveAt: now,
      })
      await handOverVoiceRequest(call, 'Pedido privado', async (id) => ({ id, queued: true }))
      const own = await request('GET')

      expect(own.status).toBe(200)
      expect(await own.json()).toMatchObject({
        requests: [{ preview: 'Pedido privado', state: 'queued' }],
      })
      const strangers = await Promise.all([
        request('GET', 'voice-guest'),
        request('GET', 'voice-owner', new ObjectId().toHexString()),
      ])

      for (const response of strangers) {
        expect(response.status).toBe(404)
        expect(await response.text()).not.toContain('Pedido privado')
      }
      expect((await request('DELETE', 'voice-guest')).status).toBe(404)
      await projects().updateOne({ _id: projectId }, { $set: { memberIds: [] } })
      expect((await request('GET')).status).toBe(404)
      expect((await request('DELETE')).status).toBe(404)
      expect(await voiceRequests().countDocuments({ sessionId })).toBe(1)
      await projects().updateOne({ _id: projectId }, { $set: { memberIds: [signer] } })
      expect((await request('DELETE')).status).toBe(204)
      expect(await voiceRequests().countDocuments({ sessionId })).toBe(0)
    } finally {
      await projects().deleteOne({ _id: projectId })
      await agentConversations().deleteMany({ sessionId })
      await voiceRequests().deleteMany({ sessionId })
      await closeDb()
    }
  },
)
