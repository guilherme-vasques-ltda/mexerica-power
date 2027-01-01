// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import {
  createMemoryRecord,
  agentMemories,
  getMemoryRecord,
  getTeamMemory,
  searchMemoryRecords,
  memoryTextHash,
  teamMemories,
} from '@/lib/agent/memory-native/store'
import { ensurePublishedMemory } from '@/lib/agent/memory-native/store/publish-revision'
import { createReviewControls } from '@/lib/agent/memory-native/store/reviews'
import { getMemoryProvider } from '@/lib/agent/memory-slots'
import { ingestEventSnapshots } from '@/lib/agent/memory-slots/ingest-events'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { signNuphosToken } from '@/lib/identity/token'
import { listMethodCandidates } from '@/mexerica/memory-control/candidates'
import { collectQuotes } from '@/mexerica/memory-control/evidence'
import { reviewDue } from '@/mexerica/memory-control/scheduler'
import { memoryAllowed, preferences, settings } from '@/mexerica/memory-control/settings'
import { MEMORY_CONTROL_DATA } from '@/mexerica/team-data/memory-control-data'
import { METHOD_DATA } from '@/mexerica/team-data/method-data'
import { agent } from '@/routes/agent'

import type { AgentMessage } from '@/lib/agent/db/shared'
import type { AgentMemoryRecord } from '@/lib/agent/memory-native/types'
import type { ReviewItem } from '@/lib/agent/memory-slots/types-records'

const id = () => new ObjectId().toHexString()
const teamId = id()
const userId = id()
const sessionId = crypto.randomUUID()
const second = crypto.randomUUID()
const owner = { userId, teamId }
const hybridVector = { model: 'test-model', hash: 'internal-hash', data: 'vector-sentinel' }
const now = new Date()
const app = new Hono().route('/agent', agent).onError(errorHandler)
const records = getMemoryProvider('native')!.records!
const queue = () => db().collection('mexerica_memory_reviews')
let token: string
const call = (path: string, method = 'GET', body?: unknown, auth = token, scope = 'personal') =>
  app.request(`/agent/${path}?teamId=${teamId}&scope=${scope}`, {
    method,
    headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
const change = (key: string, revision: number, data: Record<string, unknown>, scope = 'personal') =>
  call(`memories/${key}/manage`, 'POST', { revision, ...data }, token, scope)
const update = (revision: number, data: Record<string, unknown>) =>
  call('memory-settings', 'PUT', { revision, ...data })
const save = (text: string, conversationId = sessionId) =>
  createMemoryRecord({
    teamId,
    scope: 'personal',
    ownerUserId: userId,
    type: 'fact',
    source: 'save_memory',
    text,
    conversationId,
  })
const item = (key: string) => agentMemories().findOne({ _id: new ObjectId(key) })
const get = (key: string) => getMemoryRecord(key, userId, teamId, second)
const recall = () => records.personalRecall!({ ...owner, query: 'tools' })
const search = () => searchMemoryRecords(userId, teamId, 'tools', 8, { sessionId: second })

async function list() {
  const response = await call('memory-reviews')

  expect(response.status).toBe(200)

  return ((await response.json()) as { items: ReviewItem[] }).items
}
const decide = (row: ReviewItem, action = 'accept') =>
  call(`memory-reviews/${row.id}`, 'POST', { action, revision: row.revision })

async function task(session: string, patch = {}) {
  await agentConversations().insertOne({
    ...owner,
    sessionId: session,
    title: 'App',
    firstMessage: 'Olá',
    messageCount: 1,
    createdAt: now,
    lastActiveAt: now,
    metadata: { source: 'app' },
    generalAccess: 'none',
    ...patch,
  })
}
async function fact(text: string, patch: Partial<AgentMemoryRecord> = {}) {
  const _id = new ObjectId()

  await agentMemories().insertOne({
    _id,
    ownerUserId: userId,
    teamId,
    scope: 'personal',
    type: 'fact',
    source: 'save_memory',
    conversationId: sessionId,
    text,
    textHash: memoryTextHash(text),
    categories: [],
    createdAt: now,
    updatedAt: now,
    ...patch,
  })

  return _id.toHexString()
}
let index = 0

async function said(session: string, text: string, extra: Partial<AgentMessage> = {}) {
  const at = new Date(now.getTime() + ++index * 100)
  const _id = new ObjectId()

  await agentMessages().insertOne({
    _id,
    userId,
    sessionId: session,
    messageId: id(),
    index,
    role: 'user',
    parts: [{ type: 'text', text }],
    metadata: {
      version: 1,
      sender: { type: 'user', id: userId, displayName: 'Owner' },
      source: 'nuphos',
      sentAt: at.toISOString(),
    },
    createdAt: at,
    updatedAt: at,
    ...extra,
  })

  return _id
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Native memory controls', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await getMemoryProvider('native')!.setup()
    await users().insertOne({
      _id: new ObjectId(userId),
      name: userId,
      username: userId,
      email: `${userId}@example.invalid`,
      language: 'en',
      avatarURL: '',
      createdAt: now,
      updatedAt: now,
    })
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Test',
      avatarUrl: '',
      ownerID: new ObjectId(userId),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [{ userId: new ObjectId(userId), role: 'ADMINISTRATOR', joinedAt: now }],
    })
    token = await createUserSession(userId)
  })
  afterEach(async () => {
    await agentMemories().deleteMany({ teamId })
    await teamMemories().deleteMany({ teamId })
    await agentMessages().deleteMany({ userId })
    await agentConversations().deleteMany({ userId })
    await settings().deleteMany({ userId })
    await db().collection('mexerica_memory_writes').deleteMany({ teamId })
    await queue().deleteMany({ userId })
    await ingestEventSnapshots().deleteMany({ userId })
  })
  afterAll(async () => {
    if (!token) return
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await users().deleteOne({ _id: new ObjectId(userId) })
    await userSessions().deleteMany({ userId })
    await closeDb()
  })
  test('the memory model is offered to every confirmed account, checked and saved', async () => {
    const original = { ...config.mexericaAiGateway }
    const read = async () =>
      (await (await call('memory-settings')).json()) as Record<string, unknown>
    const pick = { routeId: 'memoria', effort: 'medium' }

    try {
      Object.assign(config.mexericaAiGateway, {
        enabled: true,
        allowedUsers: [],
        routes: [
          { id: 'mexerica', route: 'dynamic/mexerica' },
          { id: 'memoria', route: 'openrouter/meta/muse-ember-1.1' },
        ],
      })
      expect((await read()).memoryModels).toEqual([])
      expect((await update(0, { memoryModel: pick })).status).toBe(400)
      await users().updateOne(
        { _id: new ObjectId(userId) },
        { $set: { signupSource: { via: 'email' } } },
      )
      config.mexericaAiGateway.enabled = false
      expect((await read()).memoryModels).toEqual([])
      config.mexericaAiGateway.enabled = true
      const offered = await read()

      expect(offered.memoryModel).toBeUndefined()
      expect(offered.memoryModels).toMatchObject([
        { id: 'memoria', provider: 'openrouter', recommended: true },
      ])
      expect((await update(0, { memoryModel: { ...pick, routeId: 'mexerica' } })).status).toBe(400)
      expect((await update(0, { memoryModel: { ...pick, effort: 'max' } })).status).toBe(400)
      expect((await update(0, { memoryModel: pick })).status).toBe(200)
      expect((await update(1, { paused: true })).status).toBe(200)
      expect((await read()).memoryModel).toEqual(pick)
      expect((await update(2, { memoryModel: null })).status).toBe(200)
      expect((await read()).memoryModel).toBeNull()
      expect(
        (await update(3, { memoryModel: { runtimeId: 'not-mine', model: 'gpt-6-luna' } })).status,
      ).toBe(400)
      expect((await update(3, { memoryModel: 'auto' })).status).toBe(200)
      expect(await read()).not.toHaveProperty('memoryModel')
      expect((await read()).memoryConnections).toEqual([])
    } finally {
      Object.assign(config.mexericaAiGateway, original)
      await users().updateOne({ _id: new ObjectId(userId) }, { $unset: { signupSource: '' } })
    }
  })
  test('strict owner, team and human identity checks protect history and changes', async () => {
    const key = await fact('Design rules')

    expect(
      (await call(`memories/${key}/history`, 'GET', undefined, signNuphosToken(userId, 60))).status,
    ).toBe(403)
    expect(
      (await call('memory-settings', 'GET', undefined, signNuphosToken(userId, 60))).status,
    ).toBe(403)
    expect((await change(key, 0, { action: 'forget' }, 'team')).status).toBe(404)
    expect((await change(key, 0, { action: 'forget', userId })).status).toBe(400)
    expect(
      (await change(key, 0, { action: 'correct', text: 'postgres://app:supersecret1@host/db' }))
        .status,
    ).toBe(400)
    for (const patch of [
      { ownerUserId: id() },
      { restrictedToSessionId: sessionId },
      { teamId: null },
    ]) {
      const hidden = await fact('Private rules', patch)

      expect((await change(hidden, 0, { action: 'forget' })).status).toBe(404)
      expect((await call(`memories/${hidden}/history`)).status).toBe(404)
      await agentMemories().deleteOne({ _id: new ObjectId(hidden) })
    }
    const shared = await fact('Shared rules', { scope: 'team', ownerUserId: null })

    expect(
      (await change(shared, 0, { action: 'correct', text: 'Safe shared update' }, 'team')).status,
    ).toBe(200)
    expect((await change(shared, 1, { action: 'forget' }, 'team')).status).toBe(200)
  })
  test('opening one memory obeys its owner, its scope and its current state', async () => {
    const open = async (key: string, scope = 'personal') => {
      const response = await call(`memories/${key}`, 'GET', undefined, token, scope)

      return { status: response.status, body: await response.text() }
    }
    const mine = await fact('My rule')
    const shared = await fact('Team rule', { scope: 'team', ownerUserId: null })
    const foreign = await fact('Private to someone else', { ownerUserId: id() })
    const otherTeam = await fact('Elsewhere', { scope: 'team', ownerUserId: null, teamId: id() })
    const removed = await fact('Removed rule', { disabledAt: now })

    expect((await open(mine)).status).toBe(200)
    expect((await open(shared, 'team')).status).toBe(200)
    for (const [key, scope] of [
      [foreign, 'personal'],
      [foreign, 'team'],
      [mine, 'team'],
      [shared, 'personal'],
      [otherTeam, 'team'],
      [removed, 'personal'],
    ] as const) {
      const { status, body } = await open(key, scope)

      expect(status).toBe(404)
      expect(body).not.toMatch(/Private to someone else|My rule|Team rule|Elsewhere|Removed rule/)
    }
    await agentMemories().deleteOne({ _id: new ObjectId(otherTeam) })
  })
  test('vector stays internal on reads and is discarded on supersede', async () => {
    const key = await fact('Old instructions', { hybridVector })
    const row = await get(key)

    expect(row?.text).toBe('Old instructions')
    expect(row).not.toHaveProperty('hybridVector')
    for (const path of ['memories', `memories/${key}`, `memories/${key}/history`]) {
      const result = await call(path)

      expect(result.status).toBe(200)
      expect(await result.text()).not.toContain(hybridVector.data)
    }
    expect((await item(key))?.hybridVector).toEqual(hybridVector)
    const result = await createMemoryRecord({
      teamId,
      scope: 'personal',
      ownerUserId: userId,
      type: 'fact',
      source: 'save_memory',
      text: 'New instructions',
      conversationId: sessionId,
      supersedes: key,
    })

    expect(result.ok).toBe(true)
    expect(await item(key)).not.toHaveProperty('hybridVector')
  })

  test('team records and Playbooks drop the vector on removal, restoration and retirement', async () => {
    const viewer = { ...owner, scope: 'team' as const }
    const prior = new ObjectId()
    const proposal = {
      _id: new ObjectId(),
      teamId,
      userId,
      conversationId: sessionId,
      status: 'published' as const,
      idempotencyKey: id(),
      createdAt: now,
      expiresAt: now,
      draftGene: {
        title: 'Release checklist',
        triggerSignals: [],
        investigationPath: [],
        traps: [],
        doNotUseWhen: [],
      },
      draftCapsule: {
        problem: 'Release',
        outcome: 'confirmed' as const,
        actions: [],
        verification: [],
        conversationId: sessionId,
        toolCallIds: [],
        authorUserId: userId,
        observedAt: now,
      },
    }

    await ensurePublishedMemory(proposal, prior, userId)
    await teamMemories().updateOne({ _id: prior }, { $set: { hybridVector } })
    const playbook = await getTeamMemory(teamId, prior.toHexString(), { userId })

    expect(playbook?.gene.title).toBe(proposal.draftGene.title)
    expect(playbook).not.toHaveProperty('hybridVector')
    const team = await fact('Team fact', { scope: 'team', ownerUserId: null, hybridVector })

    for (const key of [team, prior.toHexString()]) {
      const collection = db().collection(
        key === team ? agentMemories().collectionName : teamMemories().collectionName,
      )
      const filter = { _id: new ObjectId(key) }
      const detail = await call(`memories/${key}`, 'GET', undefined, token, 'team')

      expect(detail.status).toBe(200)
      expect(await detail.text()).not.toContain(hybridVector.data)
      expect((await collection.findOne(filter))?.hybridVector).toEqual(hybridVector)
      expect(await records.delete!(key, viewer)).toBe(true)
      expect(await collection.findOne(filter)).not.toHaveProperty('hybridVector')
      await collection.updateOne(filter, { $set: { hybridVector } })
      expect(await records.restore!(key, viewer)).toBe(true)
      expect(await collection.findOne(filter)).not.toHaveProperty('hybridVector')
    }
    await teamMemories().updateOne({ _id: prior }, { $set: { hybridVector } })
    await ensurePublishedMemory({ ...proposal, supersedesMemoryId: prior }, new ObjectId(), userId)
    expect((await teamMemories().findOne({ _id: prior }))?.status).toBe('superseded')
    expect(await teamMemories().countDocuments({ teamId, hybridVector: { $exists: true } })).toBe(0)
  })

  test('correction removes stale metadata, retains history, rejects stale saves and blocks reentry after purge', async () => {
    const key = await fact('Original wording', {
      title: 'Original',
      hybridVector,
      keywords: ['original'],
      profileSlot: 0,
    })
    const answers = await Promise.all(
      ['New wording', 'Other wording'].map((text) => change(key, 0, { action: 'correct', text })),
    )

    expect(answers.map((res) => res.status).sort((left, right) => left - right)).toEqual([200, 409])
    const edited = await item(key)

    expect(edited?.title).toBeUndefined()
    expect(edited?.hybridVector).toBeUndefined()
    expect(edited?.profileSlot).toBeUndefined()
    expect(edited?.revision).toBe(1)
    expect(await (await call(`memories/${key}/history`)).json()).toMatchObject({
      history: [{ text: 'Original wording', origin: 'saved', revision: 0 }],
    })
    expect((await save('original  WORDING')).ok).toBe(false)
    await ingestEventSnapshots().insertOne({
      v: 1,
      provider: 'native',
      teamId,
      userId,
      conversationId: sessionId,
      turnKey: 'one',
      status: 'completed',
      saved: [{ id: key, title: edited!.text, action: 'created' }],
      at: now,
    })
    expect((await change(key, 1, { action: 'forget' })).status).toBe(200)
    const removed = await item(key)

    expect(JSON.stringify(removed)).not.toContain('wording')
    expect(removed?.history).toBeUndefined()
    expect(removed?.conversationId).toBeNull()
    expect(await get(key)).toBeNull()
    expect((await save(edited!.text)).ok).toBe(false)
    expect((await save('Original wording')).ok).toBe(false)
    expect((await call(`memories/${key}/restore`, 'POST')).status).toBe(404)
    expect((await call(`memories/${key}/history`)).status).toBe(404)
    expect(
      await records.list({
        viewer: { ...owner, scope: 'personal' },
        state: 'removed',
        cursor: null,
        limit: 10,
      }),
    ).toMatchObject({ items: [] })
    expect((await ingestEventSnapshots().findOne({ userId }))?.saved).toEqual([])
  })
  test('concurrent identical saves and corrections produce one fact in the same scope', async () => {
    const writes = await Promise.all(Array.from({ length: 10 }, () => save('My favorite editor')))

    expect(writes.every((w) => w.ok)).toBe(true)
    expect(writes.filter((w) => w.ok && !w.existing)).toHaveLength(1)
    const a = await fact('First fact')
    const b = await fact('Second fact')
    const edits = await Promise.all(
      [a, b].map((key) => change(key, 0, { action: 'correct', text: 'Coalesced fact' })),
    )

    expect(edits.map((e) => e.status).sort((left, right) => left - right)).toEqual([200, 409])
  })
  test('an archived record can be restored or explicitly forgotten, never silently revived', async () => {
    const key = await fact('Keep the team calendar', { profileSlot: 0, hybridVector })
    const viewer = { ...owner, scope: 'personal' as const }

    expect(await records.delete!(key, viewer, { reason: 'Private removal reason' })).toBe(true)
    expect((await change(key, 0, { action: 'forget' })).status).toBe(409)
    expect(await item(key)).not.toHaveProperty('hybridVector')
    await agentMemories().updateOne({ _id: new ObjectId(key) }, { $set: { hybridVector } })
    expect(await records.restore!(key, viewer)).toBe(true)
    expect(await item(key)).not.toHaveProperty('hybridVector')
    expect((await item(key))?.profileSlot).toBeUndefined()
    expect(await records.delete!(key, viewer, { reason: 'Private removal reason' })).toBe(true)
    expect((await change(key, 3, { action: 'forget' })).status).toBe(200)
    expect((await item(key))?.disabledReason).toBeUndefined()
    expect(await records.restore!(key, viewer)).toBe(false)
  })
  test('purge removes legacy duplicates and snapshots, but never another scope', async () => {
    const a = await fact('Repeated fact', { hybridVector })
    const b = await fact('Repeated   fact', { hybridVector })
    const c = await fact('repeated fact', { hybridVector })

    await agentMemories().updateOne({ _id: new ObjectId(c) }, { $unset: { textHash: '' } })
    const team = await fact('Repeated fact', { scope: 'team', ownerUserId: null, hybridVector })

    for (const memoryId of [a, b, c])
      await ingestEventSnapshots().insertOne({
        v: 1,
        provider: 'native',
        teamId,
        userId,
        conversationId: sessionId,
        turnKey: memoryId,
        status: 'completed',
        saved: [{ id: memoryId, title: 'Repeated fact', action: 'created' }],
        at: now,
      })
    expect((await change(a.toUpperCase(), 0, { action: 'forget' })).status).toBe(200)
    for (const key of [a, b, c]) {
      expect((await item(key))?.text).toBe('')
      expect(await item(key)).not.toHaveProperty('hybridVector')
      expect(await get(key)).toBeNull()
    }
    expect(await get(team)).not.toBeNull()
    expect((await item(team))?.hybridVector).toEqual(hybridVector)
    expect(
      await ingestEventSnapshots().countDocuments({ userId, 'saved.id': { $in: [a, b, c] } }),
    ).toBe(0)
    expect((await save('Repeated fact')).ok).toBe(false)
  })
  test('team writes respect the verified actor, including pause and source exclusions', async () => {
    await task(sessionId)
    const teamWrite = () =>
      createMemoryRecord({
        teamId,
        scope: 'team',
        ownerUserId: null,
        actorUserId: userId,
        type: 'fact',
        source: 'save_memory',
        text: 'Internal policy',
        conversationId: sessionId,
      })

    await update(0, { paused: true })
    expect((await teamWrite()).ok).toBe(false)
    await update(1, { paused: false, temporaryTask: { id: sessionId, enabled: true } })
    expect((await teamWrite()).ok).toBe(false)
    await update(2, { temporaryTask: { id: sessionId, enabled: false } })
    expect((await teamWrite()).ok).toBe(true)
  })

  test('settings report search by meaning without leaking where it is installed', async () => {
    const saved = config.memoryEncoderDir

    try {
      config.memoryEncoderDir = undefined
      const off = (await (await call('memory-settings')).json()) as Record<string, unknown>

      expect(off).toMatchObject({ revision: 0, paused: false, semantic: { status: 'off' } })
      expect(off).toMatchObject({ shelfLife: { fact: 90, artifact: 30, episode: 14 } })
      config.memoryEncoderDir = 'secret-folder/encoder'
      const response = await (await call('memory-settings')).text()

      expect(JSON.parse(response)).toHaveProperty('semantic', { status: 'failed' })
      expect(response).not.toContain('secret-folder')
    } finally {
      config.memoryEncoderDir = saved
    }
  })

  test('query synonym expansion preserves the original personal recall index', async () => {
    const key = await fact('Reuniões curtas funcionam melhor')

    expect(await records.setPersonalRecall!({ ...owner, memoryId: key, mode: 'relevant' })).toBe(
      'ok',
    )
    expect((await item(key))?.recallTerms).not.toContain('meeting')
    expect(await records.personalRecall!({ ...owner, query: 'meeting' })).toMatchObject([
      { id: key },
    ])
    expect(await records.personalRecall!({ ...owner, query: 'meeting-service' })).toEqual([])
  })

  test('expiry and negative feedback precede search, direct reads and profile selection', async () => {
    const key = await fact('Tools for coding', { profileSlot: 0, hybridVector })

    expect(await recall()).toHaveLength(1)
    expect(await search()).toHaveLength(1)
    expect(
      (await change(key, 0, { action: 'validity', validUntil: '2018-03-01T00:00:00Z' })).status,
    ).toBe(200)
    expect(await get(key)).toBeNull()
    expect(await item(key)).not.toHaveProperty('hybridVector')
    expect(await search()).toEqual([])
    expect(await recall()).toEqual([])
    expect((await change(key, 1, { action: 'validity', validUntil: null })).status).toBe(200)
    await agentMemories().updateOne({ _id: new ObjectId(key) }, { $set: { hybridVector } })
    expect(await get(key)).not.toBeNull()
    expect((await change(key, 2, { action: 'feedback', feedback: 'wrong' })).status).toBe(200)
    expect(await item(key)).not.toHaveProperty('hybridVector')
    expect(await get(key)).toBeNull()
    expect(await (await call(`memories/${key}`)).json()).toMatchObject({
      governance: { revision: 3, confidence: 'contested' },
    })
    expect((await change(key, 3, { action: 'feedback', feedback: 'useful' })).status).toBe(200)
    expect(await search()).toHaveLength(1)
  })
  test('preferences block future saves and retrieval without affecting another team or manager access', async () => {
    const key = await fact('Tools for coding', { profileSlot: 0 })

    await task(sessionId)
    await task(second)
    const foreign = id()

    await task(foreign, { participantIds: [id()] })
    expect((await update(0, { ignoreSource: { id: foreign, enabled: true } })).status).toBe(404)
    expect((await update(0, { ignoreSource: { id: sessionId, enabled: true } })).status).toBe(200)
    expect((await update(0, { paused: true })).status).toBe(409)
    expect(await memoryAllowed(userId, teamId, sessionId)).toBe(false)
    expect(await memoryAllowed(userId, id(), sessionId)).toBe(true)
    expect(await get(key)).toBeNull()
    expect(await search()).toEqual([])
    expect(await recall()).toEqual([])
    expect((await save('Not allowed')).ok).toBe(false)
    expect(
      (
        await update(1, {
          ignoreSource: { id: sessionId, enabled: false },
          temporaryTask: { id: second, enabled: true },
        })
      ).status,
    ).toBe(200)
    expect((await save('Not allowed', second)).ok).toBe(false)
    expect(await get(key)).toBeNull()
    expect((await update(2, { paused: true })).status).toBe(200)
    expect(await recall()).toEqual([])
    expect((await call(`memories/${key}`)).status).toBe(200)
    expect((await update(3, { paused: false })).status).toBe(200)
    expect(await recall()).toHaveLength(1)
  })
  test('an upper-case team id is saved in lower case and team erasure ignores case', async () => {
    const upper = await app.request(`/agent/memory-settings?teamId=${teamId.toUpperCase()}`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ revision: 0, paused: true }),
    })

    expect(upper.status).toBe(200)
    expect(await settings().countDocuments({ userId, teamId })).toBe(1)
    expect(await memoryAllowed(userId, teamId, sessionId)).toBe(false)
    const lifecycle = [...MEMORY_CONTROL_DATA, ...METHOD_DATA]

    for (const { collection } of lifecycle)
      await db()
        .collection(collection)
        .insertOne({ _id: randomUUID() as never, userId, teamId: teamId.toUpperCase() })
    for (const entry of lifecycle) await entry.eraseTeam!(teamId)
    for (const { collection } of lifecycle)
      expect(await db().collection(collection).countDocuments({ userId })).toBe(0)
  })
  test('memory writes preserve ordinary text and do not persist a synthetic concealed token', async () => {
    const ordinary = 'Prefiro café e reuniões curtas'
    const saved = await save(ordinary)
    const refused = await save('ghp_\u200bAbCdEfGhIjKlMnOpQrStUvWx123456')

    expect(saved.ok).toBe(true)
    expect(refused.ok).toBe(false)
    const stored = await agentMemories().find({ teamId }).toArray()

    expect(stored).toHaveLength(1)
    expect(stored[0]?.text).toBe(ordinary)
  })
  test('owner evidence preserves ordinary text and rejects controls and invisible characters', async () => {
    await task(sessionId)
    const ordinary = 'Prefiro café e reuniões curtas'
    const accepted = await said(sessionId, ordinary)

    await said(sessionId, ordinary, { moderationRemovedAt: now })
    await said(sessionId, ordinary, { textRemovedAt: now })

    for (const character of [
      '\u0001',
      '\u200b',
      '\u200d',
      '\u2060',
      '\ufeff',
      '\u202e',
      '\u{E0041}',
    ])
      await said(sessionId, `Prefiro café${character} e reuniões curtas`)

    const quotes = await collectQuotes(owner, await preferences(owner), [sessionId])

    expect(quotes).toHaveLength(1)
    expect(quotes[0]?.pointer.id.equals(accepted)).toBe(true)
    expect(quotes[0]?.text).toBe(ordinary)
  })
  test('Dreaming queues only private evidence of the previous day and leaves decisions to the owner', async () => {
    const text = 'Idioma: inglês'
    const key = await fact(text)

    await task(sessionId)
    await task(second)
    await said(sessionId, text, { createdAt: new Date(now.getTime() - 2 * 86400000) })
    await said(sessionId, 'Idioma: português')
    await said(second, 'Idioma: espanhol')
    await said(sessionId, 'Idioma: francês', { turnOrigin: 'autonomous' })
    await said(sessionId, 'Idioma: alemão', { createdAt: new Date(now.getTime() + 86400000) })
    const defaults = await preferences(owner)

    expect(defaults).toMatchObject({ captureEnabled: false, dreamingEnabled: false })
    expect((await update(0, { dreamingTimeZone: 'invalid' })).status).toBe(400)
    expect(
      (
        await update(0, {
          dreamingEnabled: true,
          dreamingTimeZone: 'UTC',
          captureEnabled: true,
          ignoreSource: { id: second, enabled: true },
        })
      ).status,
    ).toBe(200)
    const night = (await settings().findOne(owner))!.nextDream!
    const run = (at: Date) =>
      reviewDue({ now: () => at, controls: () => createReviewControls({ now: () => at }) })

    await run(new Date(night.getTime() - 1))
    expect(await list()).toEqual([])
    await run(night)
    expect(await preferences(owner)).toMatchObject({
      captureEnabled: true,
      reviewEnabled: false,
      lastDreamingReview: { reviewed: 1, suggestions: 1 },
    })
    const [suggestion] = await list()

    expect(suggestion).toMatchObject({ kind: 'conflict', suggestedText: 'Idioma: português' })
    expect((await item(key))?.text).toBe(text)
    expect((await decide(suggestion!, 'dismiss')).status).toBe(200)
    await settings().updateOne(owner, { $set: { nextDream: night } })
    await run(night)
    expect(await list()).toEqual([])
    expect((await preferences(owner)).lastDreamingReview?.suggestions).toBe(1)
    await update(1, { paused: true })
    await run(new Date(night.getTime() + 86400000))
    expect((await preferences(owner)).lastDreamingReview?.reviewedAt).toEqual(night)
  })
  test('Dreaming checks yesterday’s private tasks even before the first memory', async () => {
    await task(sessionId, { metadata: { source: 'agent.berga' } })
    await task(second, { mexericaProjectId: id() })
    await said(second, 'Eu prefiro respostas detalhadas')
    await said(sessionId, 'Eu prefiro respostas curtas')
    await said(sessionId, 'Eu prefiro respostas diretas', { metadata: undefined })
    await update(0, { dreamingEnabled: true })
    const night = (await settings().findOne(owner))!.nextDream!

    await reviewDue({
      now: () => night,
      controls: () => createReviewControls({ now: () => night }),
    })
    expect((await preferences(owner)).lastDreamingReview).toMatchObject({
      reviewed: 0,
      statements: 1,
      suggestions: 0,
    })
    expect(await agentMemories().countDocuments({ teamId })).toBe(0)
    expect(await list()).toEqual([])
  })
  test('a night compares preferences in the same category and tolerates another worker failing', async () => {
    await task(sessionId)
    await fact('Prefiro respostas curtas.')
    await said(sessionId, 'Prefiro respostas curtas.')
    await said(sessionId, 'Prefiro modo escuro.')
    await update(0, { dreamingEnabled: true })
    const night = (await settings().findOne(owner))!.nextDream!
    const run = (at: Date) =>
      reviewDue({ now: () => at, controls: () => createReviewControls({ now: () => at }) })

    await reviewDue({
      now: () => night,
      controls: () => ({
        scan: async () => {
          throw new Error('Worker stopped')
        },
      }),
    })
    expect((await preferences(owner)).lastDreamingReview).toBeUndefined()
    await run(new Date(night.getTime() + 3600000))
    expect(await list()).toEqual([])
    await said(sessionId, 'Prefiro respostas detalhadas.', {
      createdAt: new Date(night.getTime() + 5000),
    })
    await run(new Date(night.getTime() + 86400000))
    expect(await list()).toMatchObject([{ suggestedText: 'Prefiro respostas detalhadas.' }])
  })
  test('a nightly pass excludes old conflicts, wrong memories and revoked evidence', async () => {
    const at = new Date(now.getTime() - 3 * 86400000)
    const text = 'Idioma: inglês'

    await task(sessionId)
    await fact(text, { createdAt: at, updatedAt: at })
    await said(sessionId, text, { createdAt: at })
    await said(sessionId, 'Idioma: francês', { createdAt: new Date(at.getTime() + 1000) })
    await fact('Editor: Emacs', { feedback: 'wrong' })
    await said(sessionId, 'Editor: Emacs')
    await said(sessionId, 'Editor: TeXstudio')
    await fact('Projeto: Laranja')
    await said(sessionId, 'Projeto: Laranja')
    await task(second)
    const ref = await said(second, 'Projeto: Manga')

    await update(0, { dreamingEnabled: true })
    const night = (await settings().findOne(owner))!.nextDream!
    const controls = createReviewControls({ now: () => night })

    await reviewDue({ now: () => night, controls: () => controls })
    expect((await preferences(owner)).lastDreamingReview).toMatchObject({
      reviewed: 2,
      suggestions: 1,
    })
    const [suggestion] = await list()

    expect(suggestion?.suggestedText).toBe('Projeto: Manga')
    await agentMessages().deleteOne({ _id: ref })
    expect((await decide(suggestion!)).status).toBe(409)
    expect(await list()).toEqual([])
  })
  test('only verified owner speech creates review evidence, durable dismissals and human methods', async () => {
    const text = 'Run tests before every deploy'
    const key = await fact(text)

    await task(sessionId)
    await task(second)
    await said(sessionId, text)
    await said(second, text, { metadata: undefined })
    await said(second, text, { role: 'assistant' })
    await said(second, text, { turnOrigin: 'autonomous' })
    expect(await list()).toEqual([])
    expect((await update(0, { reviewEnabled: true })).status).toBe(200)
    expect(await list()).toEqual([])
    await said(second, text)
    await reviewDue()
    expect(await queue().countDocuments({ userId })).toBe(1)
    const [pending] = await list()

    expect(pending).toMatchObject({ kind: 'recurring', memoryId: key, evidence: [text, text] })
    expect(JSON.stringify(await queue().findOne({ userId }))).not.toContain(text)
    expect(await listMethodCandidates(userId, teamId)).toEqual([])
    const choices = await Promise.all([decide(pending!), decide(pending!)])

    expect(choices.map((c) => c.status).sort((left, right) => left - right)).toEqual([200, 409])
    expect(await choices.find((c) => c.status === 200)!.json()).toEqual({
      ok: true,
      outcome: 'candidate',
    })
    expect(await listMethodCandidates(userId, teamId)).toMatchObject([{ memoryId: key, text }])
    expect((await change(key, 0, { action: 'forget' })).status).toBe(200)
    expect(await listMethodCandidates(userId, teamId)).toEqual([])
    expect(await queue().countDocuments({ userId })).toBe(0)
  })
  test('a bounded pass advances the cursor, pause and a later audience change both block approval', async () => {
    await task(sessionId)
    const text = 'Review vintage tasks'
    const key = await fact(text, { validUntil: new Date(1) })

    await said(sessionId, text)
    for (let i = 0; i < 8; i++) await fact(`Other memory ${String(i)}`)
    await update(0, { reviewEnabled: true })
    expect(await list()).toEqual([])
    expect((await settings().findOne(owner))?.cursor).toBeDefined()
    const [suggestion] = await list()

    expect(suggestion).toMatchObject({ kind: 'stale', memoryId: key })
    await update(1, { paused: true })
    expect(await list()).toEqual([])
    expect((await decide(suggestion!)).status).toBe(404)
    await update(2, { paused: false })
    await agentConversations().updateOne({ sessionId }, { $set: { participantIds: [id()] } })
    expect((await decide(suggestion!)).status).toBe(409)
    expect((await item(key))?.disabledAt).toBeUndefined()
  })
  test('proposal evidence is re-read, a changed quote cannot be accepted', async () => {
    const text = 'Idioma: inglês'

    await fact(text)
    await task(sessionId)
    await said(sessionId, text)
    const ref = await said(sessionId, 'Idioma: português')

    await update(0, { reviewEnabled: true })
    const [pending] = await list()

    expect(pending).toMatchObject({ kind: 'conflict', suggestedText: 'Idioma: português' })
    await agentMessages().deleteOne({ _id: ref })
    expect((await decide(pending!)).status).toBe(409)
    expect(await list()).toEqual([])
  })
  test('source-backed repeated correction requires an explicit decision', async () => {
    const key = await fact('Idioma: inglês')

    await task(sessionId)
    await said(sessionId, 'Idioma: inglês')
    await said(sessionId, 'Idioma: português')
    await said(sessionId, 'Idioma: português')
    await update(0, { reviewEnabled: true })
    const [pending] = await list()

    expect(pending?.kind).toBe('correction')
    expect((await item(key))?.text).toBe('Idioma: inglês')
    expect(await (await decide(pending!)).json()).toEqual({ ok: true, outcome: 'corrected' })
    expect((await item(key))?.origin).toBe('review')
    expect((await item(key))?.text).toBe('Idioma: português')
  })
  test('stale suggestions stay dismissed and duplicates archive only the older memory', async () => {
    await task(sessionId)
    await update(0, { reviewEnabled: true })
    const old = await fact('Review console errors', { validUntil: new Date(1) })

    await said(sessionId, 'Review console errors')
    const [stale] = await list()

    expect(stale?.kind).toBe('stale')
    expect(await (await decide(stale!, 'dismiss')).json()).toEqual({
      ok: true,
      outcome: 'dismissed',
    })
    expect(await list()).toEqual([])
    expect((await item(old))?.disabledAt).toBeUndefined()
    const first = await fact('Prefer short titles')
    const next = await fact('Prefer short titles.')

    await said(sessionId, 'Prefer short titles')
    await said(sessionId, 'Prefer short titles.')
    const [duplicate] = await list()

    expect(duplicate).toMatchObject({ kind: 'duplicate', memoryId: first, otherId: next })
    expect(await (await decide(duplicate!)).json()).toEqual({ ok: true, outcome: 'archived' })
    expect(await get(first)).toBeNull()
    expect(await get(next)).not.toBeNull()
  })
  test('Useful renews the check without counting as an edit, and unmarking takes it back', async () => {
    const old = new Date(Date.now() - 100 * 86_400_000)
    const key = await fact('Prazo do contrato', { createdAt: old, updatedAt: old })
    const freshness = async () =>
      ((await (await call(`memories/${key}`)).json()) as { governance: object }).governance

    expect(await freshness()).toMatchObject({ stale: true, staleAfterDays: 90 })
    expect((await change(key, 0, { action: 'feedback', feedback: 'useful' })).status).toBe(200)
    expect(await freshness()).toMatchObject({ stale: false, confidence: 'confirmed' })
    expect((await item(key))?.updatedAt).toEqual(old)
    expect((await item(key))?.lastVerifiedAt?.getTime()).toBeGreaterThan(old.getTime())
    expect((await change(key, 1, { action: 'feedback', feedback: null })).status).toBe(200)
    expect(await item(key)).not.toHaveProperty('lastVerifiedAt')
    expect(await freshness()).toMatchObject({ stale: true })
    expect((await change(key, 2, { action: 'correct', text: 'Prazo novo' })).status).toBe(200)
    expect(await freshness()).toMatchObject({ stale: false })
    expect((await item(key))!.updatedAt.getTime()).toBeGreaterThan(old.getTime())
  })
  test('review lists follow the period, and a batch confirms, dates or removes only your own', async () => {
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000)
    const aged = (text: string, days: number, patch: Partial<AgentMemoryRecord> = {}) =>
      fact(text, { createdAt: ago(days), updatedAt: ago(days), ...patch })
    const listed = async (freshness: string, extra = '') => {
      const response = await app.request(
        `/agent/memories?teamId=${teamId}&scope=personal&freshness=${freshness}${extra}`,
        { headers: { authorization: `Bearer ${token}` } },
      )

      return (await response.json()) as {
        memories: { id: string }[]
        nextCursor: string | null
      }
    }
    const ids = async (freshness: string) => (await listed(freshness)).memories.map((m) => m.id)
    const batch = (items: unknown[], data: object, scope = 'personal') =>
      call('memories/batch', 'POST', { items, ...data }, token, scope)
    const soon = await aged('Oitenta dias', 80)
    const stale = await aged('Noventa e cinco dias', 95)
    const older = await aged('Cem dias', 100)
    const ending = await aged('Termina logo', 1, { validUntil: ago(-10) })

    await aged('Recente', 10)
    await aged('Prefere café', 200, { categories: ['Preferência'] })
    await aged('Incorreta', 200, { feedback: 'wrong' })
    await aged('Vencida', 200, { validUntil: ago(1) })
    await aged('Confirmada', 200, { lastVerifiedAt: ago(2) })
    await aged('Episódio novo', 1, { type: 'episode' })
    await aged('Removida', 200, { disabledAt: now })
    const foreign = await aged('De outra pessoa', 200, { ownerUserId: id() })

    expect(await ids('stale')).toEqual([stale, older])
    expect(await ids('soon')).toEqual([ending, soon])
    const first = await listed('stale', '&limit=1')

    expect(first.memories.map((row) => row.id)).toEqual([stale])
    const rest = await listed('stale', `&limit=1&cursor=${encodeURIComponent(first.nextCursor!)}`)

    expect(rest.memories.map((row) => row.id)).toEqual([older])
    expect(await (await call('memory-settings')).json()).toMatchObject({
      checks: { stale: 2, soon: 2 },
    })

    const mixed = [stale, foreign].map((key) => ({ id: key, revision: 0 }))

    expect((await batch(mixed, { action: 'verify' })).status).toBe(404)
    expect((await batch(mixed, { action: 'remove' })).status).toBe(404)
    expect(await item(stale)).not.toHaveProperty('lastVerifiedAt')
    expect((await item(foreign))?.disabledAt).toBeUndefined()
    const own = [stale, soon].map((key) => ({ id: key, revision: 0 }))
    const many = Array.from({ length: 51 }, () => ({ id: id(), revision: 0 }))

    expect((await batch(own, { action: 'verify' }, 'team')).status).toBe(400)
    expect((await batch(own, { action: 'forget' })).status).toBe(400)
    expect((await batch(own, { action: 'validity' })).status).toBe(400)
    expect((await batch([own[0], own[0]], { action: 'verify' })).status).toBe(400)
    expect((await batch(many, { action: 'verify' })).status).toBe(400)

    expect((await change(soon, 0, { action: 'feedback', feedback: null })).status).toBe(200)
    expect(await (await batch(own, { action: 'verify' })).json()).toEqual({
      ok: true,
      done: 1,
      conflicts: [soon],
    })
    expect(await ids('stale')).toEqual([older])
    expect((await item(stale))!.updatedAt.getTime()).toBeLessThan(ago(94).getTime())
    expect(await ids('soon')).toEqual([ending, soon])
    const validUntil = ago(-60).toISOString()

    expect(
      await (await batch([{ id: ending, revision: 0 }], { action: 'validity', validUntil })).json(),
    ).toMatchObject({ done: 1, conflicts: [] })
    expect((await item(ending))?.validUntil).toEqual(new Date(validUntil))
    expect(await ids('soon')).toEqual([soon])
    expect(
      await (await batch([{ id: older, revision: 0 }], { action: 'remove' })).json(),
    ).toMatchObject({ done: 1 })
    expect(await get(older)).toBeNull()
    expect((await call(`memories/${older}/restore`, 'POST')).status).toBe(200)
    expect(await get(older)).not.toBeNull()
  })
  test('a memory confirmed as Useful does not bring back a suggestion older than the mark', async () => {
    const old = new Date(Date.now() - 200 * 86_400_000)
    const later = new Date(old.getTime() + 1000)

    await task(sessionId)
    await update(0, { reviewEnabled: true })
    const key = await fact('Idioma: inglês', { createdAt: old, updatedAt: old })

    await said(sessionId, 'Idioma: inglês', { createdAt: old, updatedAt: old })
    await said(sessionId, 'Idioma: português', { createdAt: later, updatedAt: later })
    expect(await list()).toMatchObject([{ kind: 'conflict', memoryId: key }])
    expect((await change(key, 0, { action: 'feedback', feedback: 'useful' })).status).toBe(200)
    expect(await list()).toEqual([])
  })
  test('wrong feedback, routine revisions and concurrent personal delete fence review proposals (MEP-908)', async () => {
    const t0 = Date.now()
    const past1 = new Date(t0 - 10_000)
    const past2 = new Date(t0 - 9_000)

    await task(sessionId)
    await update(0, { reviewEnabled: true })
    const wrongId = await fact('Idioma: inglês', {
      feedback: 'wrong',
      validUntil: new Date(1),
      createdAt: past1,
      updatedAt: past1,
    })

    await said(sessionId, 'Idioma: inglês', { createdAt: past1, updatedAt: past1 })
    await said(sessionId, 'Idioma: português', { createdAt: past2, updatedAt: past2 })
    expect(await list()).toEqual([])
    expect((await change(wrongId, 0, { action: 'feedback', feedback: 'useful' })).status).toBe(200)
    const [pending] = await list()

    expect(pending).toMatchObject({ kind: 'stale', memoryId: wrongId })
    expect((await decide(pending!, 'dismiss')).status).toBe(200)
    // A routine validity/feedback revision preserves the dismissal for unchanged evidence.
    expect((await change(wrongId, 1, { action: 'feedback', feedback: 'useful' })).status).toBe(200)
    expect(await list()).toEqual([])

    const removable = await fact('Prefer concise logs', {
      validUntil: new Date(1),
      createdAt: past1,
      updatedAt: past1,
    })

    await said(sessionId, 'Prefer concise logs', { createdAt: past1, updatedAt: past1 })
    let releaseDelete!: () => void
    const readyToDelete = new Promise<void>((resolve) => {
      releaseDelete = resolve
    })
    const fencedControls = createReviewControls({
      collectQuotes: async (o, prefs, sources) => {
        const quotes = await collectQuotes(o, prefs, sources)

        // Release concurrent personal delete right at the read -> transaction boundary.
        releaseDelete()

        return quotes
      },
    })
    const [, deleted] = await Promise.all([
      fencedControls.scan(owner),
      readyToDelete.then(() => records.delete!(removable, { ...owner, scope: 'personal' })),
    ])

    expect(deleted).toBe(true)
    expect((await item(removable))?.disabledAt).toBeInstanceOf(Date)
    expect(await queue().countDocuments({ userId, memoryId: removable, state: 'pending' })).toBe(0)
    expect(await list()).toEqual([])
  })
  test('prunePendingBatch conflicts with concurrent updatePreferences re-enabling a source and preserves the proposal (MEP-908)', async () => {
    const t0 = Date.now()
    const past = new Date(t0 - 10_000)

    await task(sessionId)
    await update(0, { reviewEnabled: true })
    const key = await fact('Review release notes', {
      validUntil: new Date(1),
      createdAt: past,
      updatedAt: past,
    })

    await said(sessionId, 'Review release notes', { createdAt: past, updatedAt: past })
    const initial = await list()

    expect(initial).toHaveLength(1)
    expect(initial[0]).toMatchObject({ kind: 'stale', memoryId: key })
    expect((await update(1, { ignoreSource: { id: sessionId, enabled: true } })).status).toBe(200)
    expect(await queue().countDocuments({ userId, memoryId: key, state: 'pending' })).toBe(1)

    let txPrefReads = 0
    let releaseUnignore!: () => void
    const readyToUnignore = new Promise<void>((resolve) => {
      releaseUnignore = resolve
    })
    let markUnignored!: () => void
    const unignoreDone = new Promise<void>((resolve) => {
      markUnignored = resolve
    })
    const fencedControls = createReviewControls({
      preferences: async (o, session) => {
        const current = await preferences(o, session)

        if (session) {
          txPrefReads++
          if (txPrefReads === 1) {
            releaseUnignore()
            await unignoreDone
          }
        }

        return current
      },
    })
    const [reviewed, unignoreRes] = await Promise.all([
      fencedControls.reviews(owner),
      readyToUnignore.then(async () => {
        try {
          return await update(2, { ignoreSource: { id: sessionId, enabled: false } })
        } finally {
          markUnignored()
        }
      }),
    ])

    expect(unignoreRes.status).toBe(200)
    expect(reviewed).toEqual([])
    expect(txPrefReads).toBeGreaterThanOrEqual(2)
    expect(await queue().countDocuments({ userId, memoryId: key, state: 'pending' })).toBe(1)
    expect(await list()).toMatchObject([{ kind: 'stale', memoryId: key }])
  })
})
