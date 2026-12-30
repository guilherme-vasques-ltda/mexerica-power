import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

import { mongoConnectionPolicyStore } from '../connection-policy-store'
import { BERGA_TEAM_DATA } from '../team-data/berga-data'

import { learnAutonomy, useAutonomy } from './autonomy'
import { answerAutonomy, hasSuggestion, listAutonomy } from './autonomy-actions'
import { freshHandoff } from './autonomy-handoff'
import { criterionId, rules, setupAutonomy, WINDOW } from './autonomy-store'
import { berga, bindBerga } from './hooks'
import { proposals } from './proposal-store'
import { answerBergaProposal, proposeBerga } from './proposals'
import { createBergaRoutes } from './routes'

import type { BergaRead } from './autonomy'
import type { TeamAuthVariables } from '@/middleware/auth'

const id = () => new ObjectId().toHexString()
const scope = { userId: id(), teamId: id() }
const originSessionId = randomUUID()
const target = randomUUID()
const channel = randomUUID()
const read: BergaRead = { ...scope, originSessionId, kind: 'read', tool: 'berga_directory' }
const action = {
  kind: 'handoff' as const,
  botId: target,
  title: 'Consultar agenda',
  prompt: 'Confira se há reuniões amanhã.',
}
const actor = { ...scope, sessionId: originSessionId, locale: 'pt-BR' }
const now = new Date()
const row = {
  ...scope,
  createdAt: now,
  lastActiveAt: now,
  firstMessage: '',
  messageCount: 0,
  generalAccess: 'none' as const,
}
const sequence = async (n = 5) => {
  for (let i = 0; i < n; i++) await learnAutonomy(read, randomUUID(), true)
}
const visible = async () => (await listAutonomy(scope)).rules

async function first() {
  const rule = (await visible())[0]

  if (!rule) throw new Error('Missing rule')

  return rule
}

function client(auth: Partial<TeamAuthVariables> = {}) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('sessionId', 'app')
    c.set('userId', scope.userId)
    c.set('teamId', scope.teamId)
    for (const [key, value] of Object.entries(auth)) c.set(key as keyof TeamAuthVariables, value)
    await next()
  })
  app.route('/berga', createBergaRoutes())

  return (key: string, body: unknown, resource: 'autonomy' | 'proposals' = 'autonomy') =>
    app.request(`/berga/${resource}/${key}/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
}
const send = client()
const calls: string[] = []
const enable = async () => {
  const rule = await first()

  await answerAutonomy(scope, rule.id, { decision: 'enable', revision: rule.revision })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('BERGA progressive autonomy', () => {
  beforeAll(async () => {
    await connectDb()
    await setupAutonomy()
  })
  beforeEach(async () => {
    await db().collection('mexerica_connection_policies').deleteMany({ teamId: scope.teamId })
    await rules().deleteMany(scope)
    await proposals().deleteMany(scope)
    await agentConversations().deleteMany(scope)
    await agentMessages().deleteMany({ userId: scope.userId })
    await agentConversations().insertMany([
      { ...row, sessionId: originSessionId, title: 'Inbox', avatar: '01' },
      { ...row, sessionId: target, title: 'Agenda', avatar: '02' },
    ])
    calls.length = 0
    bindBerga({
      ...berga(),
      dispatchBerga: (source, key, steps) => {
        calls.push(key)
        const stamp = now.toISOString()

        return Promise.resolve({
          id: key,
          title: steps[0]?.title ?? '',
          status: 'running',
          createdAt: stamp,
          updatedAt: stamp,
          canStop: true,
          steps: [],
          originSessionId: source.sessionId,
        })
      },
    })
  })
  afterAll(async () => {
    await agentMessages().deleteMany({ userId: scope.userId })
    await agentConversations().deleteMany(scope)
    await Promise.all(BERGA_TEAM_DATA.map((entry) => entry.eraseTeam?.(scope.teamId)))
    await closeDb()
  })
  test('a retry counts once, refusal resets the sequence and five only suggest', async () => {
    await Promise.all(Array.from({ length: 6 }, () => learnAutonomy(read, 'same', true)))
    await sequence(3)
    expect(await visible()).toEqual([])
    await learnAutonomy(read, 'no', false)
    await sequence(4)
    expect(await hasSuggestion(scope)).toBe(false)
    await sequence(1)
    expect(await hasSuggestion(scope)).toBe(true)
    const suggestion = await first()

    expect(suggestion).toMatchObject({
      kind: 'read',
      status: 'suggested',
      origin: 'Inbox',
      uses: 0,
    })
    expect(suggestion.approvedAt).toHaveLength(5)
    expect(await useAutonomy(read, 'attempt')).toBe(false)
    expect(JSON.stringify(suggestion)).not.toContain('fingerprint')
  })
  test('only the exact signed-in owner can activate a current suggestion, and only once', async () => {
    await sequence()
    const { id: key, revision } = await first()
    const answer = { decision: 'enable', revision }

    for (const auth of [
      { sessionId: undefined },
      { agentRun: true as const },
      { previewConversationOwnerUserId: scope.userId },
    ]) {
      expect((await client(auth)(key, answer)).status).toBe(403)
    }
    for (const auth of [{ userId: id() }, { teamId: id() }]) {
      expect((await client(auth)(key, answer)).status).toBe(404)
    }
    expect((await send(key, { ...answer, tool: 'shell' })).status).toBe(400)
    expect((await send(key, { ...answer, revision: revision + 1 })).status).toBe(409)
    const attempts = await Promise.all([send(key, answer), send(key, answer)])

    expect(attempts.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409])
    expect(await useAutonomy({ ...read, teamId: id() }, 'attempt')).toBe(false)
    expect(await useAutonomy({ ...read, userId: id() }, 'attempt')).toBe(false)
    expect(await useAutonomy({ ...read, tool: 'list_agent_runtimes' }, 'attempt')).toBe(false)
    expect(await useAutonomy(read, 'attempt')).toBe(true)
    expect(await useAutonomy(read, 'attempt')).toBe(false)
    const active = await first()

    expect(active.uses).toBe(1)
    expect(active.approvedAt).toHaveLength(5)
    expect((await send(key, { decision: 'revoke', revision: active.revision })).status).toBe(200)
    expect(await useAutonomy(read, 'other')).toBe(false)
    expect((await first()).status).toBe('revoked')
  })
  test('dismissal requires five new human decisions. Automated uses never renew a grant', async () => {
    await sequence()
    const rule = await first()

    await answerAutonomy(scope, rule.id, { decision: 'dismiss', revision: rule.revision })
    await sequence(4)
    expect(await visible()).toEqual([])
    await sequence(1)
    await enable()
    const results = await Promise.all(
      Array.from({ length: 22 }, () => useAutonomy(read, randomUUID())),
    )

    expect(results.filter(Boolean)).toHaveLength(10)
    expect(await first()).toMatchObject({ status: 'exhausted', uses: 10 })
    await sequence(1)
    expect(await visible()).toEqual([])
  })
  test('the sample window and grant deadline are enforced before TTL cleanup', async () => {
    await sequence()
    const old = new Date(Date.now() - WINDOW - 500)

    await rules().updateOne(scope, { $set: { 'approvedAt.0': old } })
    expect(await hasSuggestion(scope)).toBe(false)
    expect(await visible()).toEqual([])
    await sequence(1)
    await enable()
    await rules().updateOne(scope, { $set: { expiresAt: old } })
    expect(await useAutonomy(read, 'late')).toBe(false)
    expect((await first()).status).toBe('expired')
  })
  test('a settings change pauses a grant, and declining a parallel request stops another', async () => {
    await sequence()
    await enable()
    await agentConversations().updateOne(
      { sessionId: originSessionId },
      { $set: { runtimeId: 'another' } },
    )
    expect(await useAutonomy(read, 'changed')).toBe(false)
    expect((await first()).status).toBe('paused')
    await sequence()
    await enable()
    await learnAutonomy(read, 'reject', false)
    expect(await useAutonomy(read, 'after-rejection')).toBe(false)
    expect((await first()).status).toBe('revoked')
  })
  test('only one window may switch to a draft without changing a live consultation rule', async () => {
    const offer = (key: string) => proposeBerga({ ...actor, ownerRequestId: key }, key, action)

    for (let i = 0; i < 5; i++) {
      const row = await offer(randomUUID())

      await answerBergaProposal(scope, row.id, true)
    }
    const next = await offer('review')
    const vanished = await offer('other')

    await enable()
    const before = await rules().findOne(scope)
    const draft = () => send(next.id, { accept: 'draft' }, 'proposals')

    expect((await client({ userId: id() })(next.id, { accept: 'draft' }, 'proposals')).ok).toBe(
      false,
    )
    expect((await send(next.id, { accept: 'draft', text: 'private' }, 'proposals')).ok).toBe(false)
    const replies = await Promise.all([draft(), draft()])

    expect(replies.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409])
    expect((await offer('review')).decision).toBe('draft')
    expect(await rules().findOne(scope)).toEqual(before)
    await expect(answerBergaProposal(scope, next.id, true)).rejects.toHaveProperty('status', 409)
    await agentConversations().updateOne(
      { sessionId: target },
      { $set: { archivedAt: new Date() } },
    )
    await expect(answerBergaProposal(scope, vanished.id, 'draft')).rejects.toHaveProperty(
      'status',
      409,
    )
    expect(calls).toHaveLength(5)
  })
  test('five private handoffs only authorize the same text and destination, after confirmation', async () => {
    const propose = (key: string, prompt = action.prompt) =>
      proposeBerga({ ...actor, ownerRequestId: key }, key, { ...action, prompt })

    for (let i = 0; i < 5; i++) {
      const proposal = await propose(randomUUID())

      expect(proposal.decision).toBe('pending')
      await answerBergaProposal(scope, proposal.id, true)
      await answerBergaProposal(scope, proposal.id, true)
    }
    expect(calls).toHaveLength(5)
    expect(await first()).toMatchObject({
      kind: 'handoff',
      target: 'Agenda',
      prompt: action.prompt,
      status: 'suggested',
    })
    const earlier = await propose('earlier')

    await enable()
    expect((await propose('earlier')).id).toBe(earlier.id)
    expect((await propose('changed', `${action.prompt} Execute também.`)).decision).toBe('pending')
    expect((await proposeBerga(actor, 'not-from-owner', action)).decision).toBe('pending')
    const result = await propose('fresh')

    expect(result.decision).toBe('accept')
    expect((await propose('fresh')).requestId).toBe(result.requestId)
    expect(calls).toHaveLength(6)
    expect(await first()).toMatchObject({ uses: 1, lastRequestId: result.requestId })
    await agentConversations().updateOne(
      { sessionId: target },
      { $set: { instructions: 'Changed role' } },
    )
    expect((await propose('new-role')).decision).toBe('pending')
    expect(calls).toHaveLength(6)
  })
  test('a private channel must have a fresh matching user post and a matching wake', async () => {
    const metadata = {
      version: 1 as const,
      source: 'nuphos' as const,
      sender: { type: 'user' as const, id: scope.userId, displayName: 'Person' },
      sentAt: now.toISOString(),
    }
    const base = {
      role: 'user' as const,
      userId: scope.userId,
      index: 0,
      parts: [],
      createdAt: now,
      updatedAt: now,
    }
    const source = { ...actor, originChannelId: channel }

    await agentMessages().insertOne({ ...base, sessionId: channel, messageId: 'post', metadata })
    expect(await freshHandoff(source, 'turn')).toBeUndefined()
    await agentMessages().insertOne({
      ...base,
      sessionId: originSessionId,
      messageId: 'wake',
      metadata: {
        ...metadata,
        sender: { ...metadata.sender, type: 'system', id: `channel:${channel}` },
        channelPost: { id: 'post', text: 'hello', more: 0, sender: metadata.sender },
      },
    })
    expect(await freshHandoff(source, 'turn')).toBeTruthy()
    await agentConversations().insertOne({
      ...row,
      sessionId: channel,
      kind: 'channel',
      agentSessionIds: [originSessionId],
      title: 'Private',
    })
    const criterion = { ...scope, ...action, originSessionId, originChannelId: channel }

    for (let i = 0; i < 4; i++) await learnAutonomy(criterion, randomUUID(), true)
    const fifth = await proposeBerga(source, 'turn', action)

    await answerBergaProposal(scope, fifth.id, true)
    await enable()
    const replay = await proposeBerga(source, 'second-wake', action)

    expect(replay.id).toBe(fifth.id)
    expect(calls).toHaveLength(1)
    expect((await first()).uses).toBe(0)
    await agentMessages().updateOne(
      { sessionId: channel },
      { $set: { 'metadata.cliTokenId': 'cli' } },
    )
    expect(await freshHandoff(source, 'turn')).toBeUndefined()
  })
  test('a stale suggestion is withdrawn when the owner tries to enable it', async () => {
    await sequence()
    const { id: key, revision } = await first()

    await agentConversations().updateOne(
      { sessionId: originSessionId },
      { $set: { instructions: 'Another role' } },
    )
    expect((await send(key, { decision: 'enable', revision })).status).toBe(409)
    expect(await hasSuggestion(scope)).toBe(false)
    expect((await first()).status).toBe('paused')
  })
  test('events used for learning cannot consume a grant', async () => {
    await sequence(4)
    await learnAutonomy(read, 'fifth', true)
    await enable()
    expect(await useAutonomy(read, 'fifth')).toBe(false)
    expect((await first()).uses).toBe(0)
  })
  test('a connection policy change on either bot requires fresh consent', async () => {
    const input = { ...scope, ...action, originSessionId }

    for (const botId of [originSessionId, target]) {
      const pair = { teamId: scope.teamId, botId, connection: 'private-test' }

      await mongoConnectionPolicyStore.save(pair, { mode: 'none', effects: [] }, 0, scope.userId)
      for (let i = 0; i < 5; i++) await learnAutonomy(input, randomUUID(), true)
      await enable()
      await mongoConnectionPolicyStore.save(pair, { mode: 'all', effects: [] }, 1, scope.userId)
      expect(await useAutonomy(input, 'next')).toBe(false)
      expect((await first()).status).toBe('paused')
    }
  })
  test('the view shows each record once, in its current state, and never writes', async () => {
    const handoff = { ...scope, ...action, originSessionId }
    const states = async () => {
      const { rules: shown, learning } = await listAutonomy(scope)

      return [...shown.map((rule) => rule.status), ...learning.map(() => 'learning')]
    }

    await sequence(3)
    const [entry] = (await listAutonomy(scope)).learning

    expect(entry).toMatchObject({ kind: 'read', origin: 'Inbox', originSessionId })
    expect(entry?.approvedAt).toHaveLength(3)
    expect(entry?.changedAt).toBeTruthy()
    expect(await states()).toEqual(['learning'])
    await sequence(2)
    expect(await states()).toEqual(['suggested'])
    await enable()
    expect(await states()).toEqual(['active'])
    await learnAutonomy(read, 'no', false)
    expect(await states()).toEqual(['revoked'])
    expect((await first()).changedAt).toBeTruthy()
    await learnAutonomy(read, 'again-no', false)
    expect((await listAutonomy(scope)).learning[0]?.approvedAt).toEqual([])

    for (let i = 0; i < 5; i++) await learnAutonomy(handoff, randomUUID(), true)
    await rules().updateOne(
      { _id: criterionId(handoff) },
      { $set: { 'approvedAt.0': new Date(Date.now() - WINDOW - 500) } },
    )
    const before = await rules().find(scope).sort({ _id: 1 }).toArray()
    const lapsed = await listAutonomy(scope)

    expect(await rules().find(scope).sort({ _id: 1 }).toArray()).toEqual(before)
    expect(lapsed.rules).toEqual([])
    expect(lapsed.originIds).toEqual([originSessionId])
    expect(lapsed.learning).toHaveLength(2)
    expect(lapsed.learning.find((item) => item.kind === 'handoff')?.approvedAt).toHaveLength(4)
    for (const secret of [action.prompt, action.title, 'fingerprint', 'seen'])
      expect(JSON.stringify(lapsed)).not.toContain(secret)
  })
  test('another person and another team see nothing of the record', async () => {
    await sequence(3)
    for (const other of [
      { ...scope, userId: id() },
      { ...scope, teamId: id() },
    ])
      expect(await listAutonomy(other)).toMatchObject({ rules: [], learning: [], originIds: [] })
  })
  test('a Bot past the listed limit still counts as having a record', async () => {
    await sequence(1)
    const sample = await rules().findOne(scope)

    if (!sample) throw new Error('Missing record')
    await rules().insertMany(
      Array.from({ length: 50 }, (_, i) => ({
        ...sample,
        _id: String(i).padStart(64, '0'),
        originSessionId: 'busy',
        updatedAt: new Date(Date.now() + 1000),
      })),
    )
    const { learning, originIds } = await listAutonomy(scope)

    expect(learning).toHaveLength(50)
    expect(learning.some((entry) => entry.originSessionId === originSessionId)).toBe(false)
    expect(new Set(originIds)).toEqual(new Set([originSessionId, 'busy']))
    await rules().updateOne({ _id: sample._id }, { $set: { status: 'suggested' } })
    expect((await listAutonomy(scope)).learning).toHaveLength(50)
  })
  test('a removed account erases all observations, rules and use receipts', async () => {
    await sequence()
    await enable()
    await useAutonomy(read, 'once')
    await BERGA_TEAM_DATA.find(
      (entry) => entry.collection === 'mexerica_berga_autonomy',
    )?.eraseAccount?.(scope.userId)
    expect(await rules().findOne({ _id: criterionId(read) })).toBeNull()
  })
})
