import { randomUUID } from 'node:crypto'
import { afterEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'

import {
  agentAccounts,
  agentDue,
  agentStatus,
  agentView,
  connectAgent,
  disconnectAgent,
  openAgent,
} from './agents'
import { serveDueAgents } from './agent-sweep'
import { attach } from './channel'
import { bridgeLinks } from './store'
import { revokeBlockedTeamLinks } from './team-block'
import { ask } from './turns'

process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY ??= '33'.repeat(32)

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'a Captain chat sends what the person writes and brings back only new answers',
  async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Disposable Mongo required')
    await connectDb()
    const owner = new ObjectId(),
      team = new ObjectId()
    const scope = { teamId: team.toHexString(), userId: owner.toHexString() }
    const chat = randomUUID()
    const secret = 'capy_' + 'Q7w'.repeat(8)
    const now = new Date()
    const calls: { method: string; url: string; auth: string | null; body?: string }[] = []
    let answers = [{ id: 'old', source: 'assistant', text: 'history stays out' }]
    let refuse = false
    let captainStatus = 'running'
    let beforeSend: (() => Promise<void>) | undefined

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString()
      const method = init?.method ?? 'GET'

      calls.push({
        method,
        url,
        auth: new Headers(init?.headers).get('authorization'),
        ...(typeof init?.body === 'string' ? { body: init.body } : {}),
      })
      if (method === 'POST') await beforeSend?.()
      if (refuse) return new Response('{}', { status: 401 })
      const body = url.endsWith('/threads/cap-1')
        ? { status: captainStatus }
        : url.endsWith('/captains?limit=100')
          ? { items: [{ id: 'cap-1', name: 'Mexerica Powers' }], cursor: null }
          : method === 'POST'
            ? { id: 'sent-1', deduped: false }
            : url.includes('limit=200')
              ? { items: answers, cursor: null }
              : { items: answers, cursor: answers.at(-1)?.id ?? null }

      return new Response(JSON.stringify(body), { status: 200 })
    }) as typeof fetch

    try {
      await users().insertOne({
        _id: owner,
        name: 'Synthetic holder',
        username: scope.userId,
        email: `${scope.userId}@example.invalid`,
        language: 'pt-BR',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
      await teams().insertOne({
        _id: team,
        name: 'Synthetic team',
        avatarUrl: '',
        ownerID: owner,
        contactEmails: [],
        createdAt: now,
        updatedAt: now,
        members: [{ userId: owner, joinedAt: now, role: 'ADMINISTRATOR' as const }],
      })
      await agentConversations().insertOne({
        sessionId: chat,
        ...scope,
        title: 'Synthetic',
        firstMessage: '',
        createdAt: now,
        lastActiveAt: now,
        messageCount: 0,
        generalAccess: 'none',
        kind: 'channel',
      })

      expect(await agentStatus(scope)).toEqual([
        { provider: 'capy', connected: false },
        { provider: 'devin', connected: false },
      ])
      await expect(connectAgent(scope, 'capy', 'short')).rejects.toMatchObject({ status: 400 })
      await expect(connectAgent(scope, 'devin', secret, 'not-an-org')).rejects.toMatchObject({
        status: 400,
      })
      refuse = true
      await expect(connectAgent(scope, 'capy', secret)).rejects.toMatchObject({ status: 409 })
      expect(await agentAccounts().countDocuments({ ...scope })).toBe(0)
      refuse = false
      await connectAgent(scope, 'capy', `Bearer ${secret}`)
      const stored = JSON.stringify(await agentAccounts().findOne({ ...scope }))

      expect(stored).not.toContain(secret)
      expect((await agentStatus(scope))[0]).toEqual({ provider: 'capy', connected: true })

      await expect(openAgent(scope, 'capy', 'cap-unknown', '')).rejects.toMatchObject({
        status: 404,
      })
      const { id } = await openAgent(scope, 'capy', 'cap-1', '')
      const link = await bridgeLinks().findOne({ _id: id })

      expect(link).toMatchObject({ name: 'Mexerica Powers', provider: 'capy' })
      expect(link?.agent).toEqual({ remoteId: 'cap-1' })
      expect(calls.some((call) => call.url.includes('/messages'))).toBe(false)
      await attach(scope, id, chat, 'direct')

      answers = []
      await ask(scope, id, chat, randomUUID(), 'Status of the release?')
      await agentDue(id)
      answers = [{ id: 'a1', source: 'assistant', text: 'Release is green' }]
      expect(await serveDueAgents()).toBe(1)

      const sent = calls.find((call) => call.method === 'POST')

      expect(sent?.url).toBe('https://api.capy.ai/api/v1/threads/cap-1/message')
      expect(sent?.auth).toBe(`Bearer ${secret}`)
      expect(JSON.parse(sent?.body ?? '{}')).toMatchObject({
        text: 'Status of the release?',
        delivery: 'queue',
      })
      expect(calls.filter((call) => call.url.includes('/messages')).at(-1)?.url).toBe(
        'https://api.capy.ai/api/v1/threads/cap-1/messages?limit=200&after=sent-1',
      )
      const replies = await agentMessages().find({ sessionId: chat }).toArray()
      const texts = replies.map((item) => JSON.stringify(item))

      expect(texts.some((text) => text.includes('Release is green'))).toBe(true)
      expect(texts.some((text) => text.includes('history stays out'))).toBe(false)

      const after = await bridgeLinks().findOne({ _id: id })

      expect(after?.agent?.cursor).toBe('a1')
      expect(after?.turns.find((turn) => turn.text === 'Status of the release?')?.state).toBe(
        'answered',
      )

      // The same answer is not brought twice.
      await agentDue(id)
      await serveDueAgents()
      expect(await agentMessages().countDocuments({ sessionId: chat })).toBe(replies.length)

      // A Captain that stopped with an error is shown, and the notice goes once it works again.
      captainStatus = 'failed'
      await agentDue(id)
      await serveDueAgents()
      expect(agentView((await bridgeLinks().findOne({ _id: id }))!)).toMatchObject({
        stopped: true,
      })
      captainStatus = 'running'
      await agentDue(id)
      await serveDueAgents()
      expect(agentView((await bridgeLinks().findOne({ _id: id }))!)).not.toHaveProperty('stopped')

      // If the team is blocked during a provider call, the claimed pass cannot send its next
      // request or read a response. The separately authorized Capy account is still saved.
      const savedAccount = await agentAccounts().findOne(scope)

      await ask(scope, id, chat, randomUUID(), 'Provider already received this')
      const unsent = await ask(scope, id, chat, randomUUID(), 'Do not send after revocation')
      const earlierCalls = calls.length

      beforeSend = () => revokeBlockedTeamLinks([scope.teamId])
      expect(await serveDueAgents()).toBe(1)
      expect(calls.slice(earlierCalls)).toMatchObject([{ method: 'POST' }])
      expect(await agentAccounts().findOne(scope)).toEqual(savedAccount)
      const [message] = await agentMessages()
        .aggregate<{ externalBotReceipt?: unknown }>([
          {
            $match: {
              userId: scope.userId,
              sessionId: chat,
              messageId: `bridge-request-${unsent.id}`,
            },
          },
          { $project: { externalBotReceipt: 1 } },
        ])
        .toArray()

      expect(message).toBeDefined()
      expect(message?.externalBotReceipt).toBeUndefined()
      await agentDue(id)
      expect(await serveDueAgents()).toBe(0)
      expect((await bridgeLinks().findOne({ _id: id }))?.agent).toBeUndefined()

      await disconnectAgent(scope, 'capy')
      expect(await agentAccounts().countDocuments({ ...scope })).toBe(0)
      expect(await bridgeLinks().findOne({ _id: id })).toMatchObject({ revoked: true })
      expect((await bridgeLinks().findOne({ _id: id }))?.agent).toBeUndefined()
    } finally {
      await bridgeLinks().deleteMany({ teamId: scope.teamId })
      await agentAccounts().deleteMany({ teamId: scope.teamId })
      await agentConversations().deleteMany({ teamId: scope.teamId })
      await agentMessages().deleteMany({ sessionId: chat })
      await teams().deleteOne({ _id: team })
      await users().deleteOne({ _id: owner })
      await closeDb()
    }
  },
)
