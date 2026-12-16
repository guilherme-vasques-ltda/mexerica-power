// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { resolveRecordsProvider } from '@/lib/agent/memory-slots/records-wire'
import * as admission from '@/lib/agent/run-admission'
import { SkillsS3Client } from '@/lib/agent/skill-store/skills-s3'
import { PreconditionFailedError } from '@/lib/agent/skill-store/write-condition'
import { closeDb, connectDb, db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { users } from '@/lib/identity/shared'
import { updatePreferences } from '@/mexerica/memory-control/settings'
import * as encoder from '@/mexerica/memory-hybrid/encoder'
import { DIMENSIONS } from '@/mexerica/memory-hybrid/rank'
import { METHOD_DATA } from '@/mexerica/team-data/method-data'

import { sweepPlaybookMethods } from './cleanup'
import { flushRevokedSkills, revokeMemoryMethods } from './revoke'
import { createMethodRoutes } from './routes'
import { listMethods } from './service'
import { decisions } from './store'
import { methodToolModule } from './tools'

import type { WriteCondition } from '@/lib/agent/skill-store/write-condition'
import type { AuthVariables } from '@/middleware/auth'

const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const owner = { userId, teamId }
const ctx = {
  ...owner,
  sessionId: randomUUID(),
  turnKey: 'turn',
  turnOrigin: 'user' as const,
  locale: 'pt-BR',
}
const now = new Date()
const trial =
  'Quarterly report\n\nSignals: quarter\nInvestigation path:\n1. read — verify\nDo not use when:\n- draft'
const book = new ObjectId()
const text = 'Review quarterly statements before summarizing'
const tasks = Array.from({ length: 4 }, () => ({ taskId: randomUUID(), recordId: randomUUID() }))
const playbooks = () => db().collection('agent_team_memories')
const conversations = () => db().collection('agent_conversations')
const files = new Map<string, { body: string; etag: string }>()
const queueName = 'mexerica_memory_skill_cleanup'
const queue = () =>
  db().collection<{
    _id: string
    teamId: string
    userId: string
    dueAt: Date
    name: string
    etag: string
  }>(queueName)
let unavailable = false
let attempts = 0
let concurrentEdit = false
let channels: string[] = []
let duringPut: (() => Promise<unknown>) | undefined
const spies: { mockRestore(): void }[] = []

function objectStore() {
  const getObjectBody: SkillsS3Client['getObjectBody'] = (key, options) => {
    const file = files.get(key)

    if (!file) return Promise.reject(new AppError(404, 'skill_object_not_found', 'Skill not found'))
    if (options && options.ifMatch !== file.etag)
      return Promise.reject(new PreconditionFailedError(key))
    const body = Buffer.from(file.body)

    if (options && body.byteLength > options.maxBytes)
      return Promise.reject(new AppError(413, 'migration_limit', 'Skill exceeds migration limit'))

    return Promise.resolve(body)
  }

  return {
    listUnderPrefix: async (prefix: string) =>
      [...files]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, f]) => ({ key, etag: f.etag, size: Buffer.byteLength(f.body) })),
    getObjectBody,
    headObject: async (key: string) => {
      const file = files.get(key)

      return file
        ? {
            etag: file.etag,
            size: Buffer.byteLength(file.body),
            contentType: null,
            lastModified: undefined,
          }
        : null
    },
    putObject: async (key: string, body: Buffer, _type: string, condition: WriteCondition) => {
      expect(condition).toEqual({ ifNoneMatch: '*' })
      if (files.has(key)) throw new PreconditionFailedError(key)
      const etag = randomUUID()

      files.set(key, { etag, body: body.toString() })
      await duringPut?.()

      return etag
    },
    deleteObject: async (key: string, condition: { ifMatch: string }) => {
      attempts++
      if (unavailable) throw new Error('Storage unavailable')
      if (concurrentEdit) files.set(key, { etag: 'new', body: 'newer edit' })
      if (condition.ifMatch !== files.get(key)?.etag) throw new PreconditionFailedError(key)
      files.delete(key)
    },
  } as unknown as SkillsS3Client
}

const app = new Hono<{ Variables: AuthVariables }>()

app.use('*', async (c, next) => {
  c.set('userId', userId)
  c.set('sessionId', 'human')
  if (c.req.header('agent')) c.set('agentRun', true)
  await next()
})
app.onError((error, c) => {
  if (error instanceof AppError) return c.json({ error: error.code }, error.status)
  throw error
})
app.route('/agent', createMethodRoutes())

const request = (cmd?: unknown, team = teamId, agent = false) =>
  app.request(`/agent/memory-methods?teamId=${team}`, {
    method: cmd ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(agent ? { agent: 'yes' } : {}) },
    ...(cmd ? { body: JSON.stringify(cmd) } : {}),
  })

type Item = Awaited<ReturnType<typeof listMethods>>['items'][number]
const select = ({ id, revision }: Item) => ({ id, revision })
const confirm = (item: Item, index: number) => ({
  ...select(item),
  kind: 'confirm',
  attested: true,
  ...tasks[index]!,
})

async function read(source = 'playbook') {
  const result = await listMethods(owner)

  return result.items.find((m) => m.source === source)!
}
async function approve(source = 'playbook') {
  for (const i of [0, 1, 2])
    expect((await request(confirm(await read(source), i))).status).toBe(200)
  const item = await read(source)

  expect((await request({ ...select(item), kind: 'approve' })).status).toBe(200)

  return read(source)
}
async function call() {
  const module = await methodToolModule(ctx)

  return module.handlers(ctx).method_search!
}

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'private methods with real native records and Skill metadata',
  () => {
    beforeAll(async () => {
      await connectDb()
      await users().insertOne({
        _id: new ObjectId(userId),
        name: 'Owner',
        username: userId,
        email: `${userId}@example.invalid`,
        language: 'en',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
      await db()
        .collection('teams')
        .insertOne({
          _id: new ObjectId(teamId),
          ownerID: new ObjectId(userId),
          createdAt: now,
          members: [{ userId: new ObjectId(userId), role: 'VIEWER', joinedAt: now }],
        })
      spies.push(
        spyOn(SkillsS3Client, 'fromConfig').mockImplementation(objectStore),
        spyOn(admission, 'activeRunForSession').mockImplementation(async () => ({
          streamId: 's',
          actorUserId: userId,
          startedAt: '',
          channelIds: channels,
        })),
      )
    })
    afterAll(async () => {
      for (const spy of spies) spy.mockRestore()
      await db()
        .collection('teams')
        .deleteOne({ _id: new ObjectId(teamId) })
      await users().deleteOne({ _id: new ObjectId(userId) })
      await closeDb()
    })
    beforeEach(async () => {
      unavailable = false
      attempts = 0
      concurrentEdit = false
      duringPut = undefined
      channels = []
      files.clear()
      await playbooks().insertOne({
        _id: book,
        teamId,
        status: 'active',
        revision: 1,
        createdAt: now,
        updatedAt: now,
        gene: {
          title: 'Quarterly report',
          triggerSignals: ['quarter'],
          investigationPath: [{ action: 'read', check: 'verify' }],
          traps: [],
          doNotUseWhen: ['draft'],
        },
        capsules: tasks.map((t) => ({
          outcome: 'confirmed',
          conversationId: t.taskId,
          toolCallIds: [],
          problem: 'hidden capsule',
          observedAt: now,
        })),
      })
      const base = {
        ...owner,
        title: 'Private',
        metadata: { source: 'app' },
        generalAccess: 'none',
        lastActiveAt: now,
        createdAt: now,
        firstMessage: '',
      }

      await conversations().insertMany([
        ...tasks.map((t) => ({ ...base, sessionId: t.taskId })),
        {
          ...base,
          sessionId: ctx.sessionId,
          claudeCodePreviewContext: {
            activeTurnOrigin: 'user',
            activeTurnKey: ctx.turnKey,
            ownerRequestId: 'human',
            notebookSource: { streamId: 's', messageId: 'human' },
          },
        },
      ])
      await db()
        .collection('agent_messages')
        .insertMany(
          tasks.map((t) => ({
            userId,
            sessionId: t.taskId,
            messageId: randomUUID(),
            index: 0,
            role: 'user',
            createdAt: new Date(now.getTime() - 100),
            parts: [{ type: 'text', text: `Please review this report.\n${trial}` }],
            metadata: {
              version: 1,
              sender: { type: 'user', id: userId, displayName: 'Owner' },
              source: 'nuphos',
              sentAt: now.toISOString(),
            },
          })),
        )
      await db()
        .collection('agent_token_usage')
        .insertMany(
          tasks.map(({ taskId, recordId }, i) => ({
            ...owner,
            recordId,
            sessionId: taskId,
            actorUserId: userId,
            turnSource: 'app',
            operation: 'agent.turn',
            source: 'agent-runtime',
            kind: 'step_total',
            finishReason: i === 3 ? 'cancelled' : 'end_turn',
            tokens: { outputTokens: 20 },
            createdAt: now,
          })),
        )
    })
    afterEach(async () => {
      for (const name of [
        'agent_conversations',
        'agent_token_usage',
        'agent_team_memories',
        'agent_memories',
        'mexerica_memory_methods',
        queueName,
        'mexerica_memory_reviews',
        'mexerica_memory_controls',
        'skill_records',
        'skill_events',
      ])
        await db().collection(name).deleteMany({ teamId })
      await db().collection('agent_messages').deleteMany({ userId })
    })

    test('an unrelated, assisted or later request cannot prove use of this revision', async () => {
      const item = await read()
      const requests = db().collection('agent_messages')

      await requests.updateOne(
        { sessionId: tasks[0]!.taskId },
        { $set: { 'parts.0.text': 'Unrelated task' } },
      )
      await requests.updateOne(
        { sessionId: tasks[1]!.taskId },
        { $set: { 'metadata.unattested': true } },
      )
      await requests.updateOne(
        { sessionId: tasks[2]!.taskId },
        { $set: { createdAt: new Date(now.getTime() + 1) } },
      )
      for (const i of [0, 1, 2]) expect((await request(confirm(item, i))).status).toBe(409)
      expect((await read()).confirmed).toEqual([])
    })
    test('signed-in only, no capsule credit, no forged, repeated, failed or shared task credit, CAS and rejection', async () => {
      expect((await request(undefined, teamId, true)).status).toBe(403)
      expect((await request(undefined, new ObjectId().toHexString())).status).toBe(403)
      const item = await read()

      expect(item.confirmed).toEqual([])
      expect((await request({ ...select(item), kind: 'approve' })).status).toBe(409)
      const cmd = confirm(item, 0)

      expect((await request({ ...cmd, attested: false })).status).toBe(400)
      expect((await request({ ...cmd, recordId: tasks[1]!.recordId })).status).toBe(409)
      expect((await request(confirm(item, 3))).status).toBe(409)
      expect(
        (await Promise.all([request(cmd), request(cmd)]))
          .map((r) => r.status)
          .toSorted((a, b) => a - b),
      ).toEqual([200, 409])
      const next = await read()

      expect((await request(confirm(next, 0))).status).toBe(409)
      await conversations().updateOne(
        { sessionId: tasks[1]!.taskId },
        { $set: { generalAccess: 'view' } },
      )
      expect((await request(confirm(next, 1))).status).toBe(409)
      expect((await request({ ...select(next), kind: 'reject' })).status).toBe(200)
      expect((await read()).confirmed).toEqual([])
      expect((await request(confirm(await read(), 0))).status).toBe(409)
    })

    test('integrity and a changed source invalidate the precise revision', async () => {
      const item = await read()

      for (const ch of ['\u0000', '\u200b', '\u202e', '\ufe0f', '\u2800', '\n']) {
        await playbooks().updateOne({ _id: book }, { $set: { 'gene.title': `x${ch}y` } })
        expect(await read()).toBeUndefined()
      }
      await playbooks().updateOne({ _id: book }, { $set: { 'gene.title': 'Edited' } })
      expect((await request(confirm(item, 0))).status).toBe(409)
      expect((await read()).confirmed).toEqual([])
    })

    test('no unsigned, stale, bridged, mixed or public turn can load a private method', async () => {
      await approve()
      const module = await methodToolModule(ctx)
      const search = module.handlers(ctx).method_search!
      const request = { query: 'quarterly' }

      expect(JSON.stringify(await search(request))).toContain('Quarterly report')
      expect(module.handlers({ ...ctx, userId: 'outsider' })).toEqual({})
      expect(module.handlers({ ...ctx, turnKey: 'another' })).toEqual({})
      const filter = { sessionId: ctx.sessionId }
      const original = await conversations().findOne(filter)

      if (!original) throw new Error('test task missing')
      const saved = config.mexericaPublicBots.enabled

      try {
        await conversations().updateOne(filter, { $set: { avatar: 'bot', public: true } })
        config.mexericaPublicBots.enabled = true
        expect((await search(request)).isError).toBe(true)
        expect((await methodToolModule(ctx)).definitions).toEqual([])
        config.mexericaPublicBots.enabled = false
        expect(JSON.stringify(await search(request))).toContain('Quarterly report')
      } finally {
        config.mexericaPublicBots.enabled = saved
        await conversations().replaceOne(filter, original)
      }
      for (const fields of [
        { 'claudeCodePreviewContext.notebookSource': null },
        { 'claudeCodePreviewContext.notebookSource.streamId': 'next' },
        { 'claudeCodePreviewContext.notebookSource.messageId': 'new' },
        { 'claudeCodePreviewContext.notebookSource.channelId': 'room' },
        { external: 'slack' },
        { participantIds: ['other'] },
        { avatar: 'bot', participantIds: ['other'] },
        { avatar: 'bot', metadata: { source: 'slack.agent' } },
      ]) {
        await conversations().updateOne(filter, { $set: fields })
        expect((await search(request)).isError).toBe(true)
        expect((await methodToolModule(ctx)).definitions).toEqual([])
        await conversations().replaceOne(filter, original)
      }
    })

    test('approval, scoped search, private Skill, rejection and conditional withdrawal', async () => {
      const approved = await approve()
      const search = await call()
      const result = await search({ query: 'quarterly' })

      expect(JSON.stringify(result)).toContain('Quarterly report')
      expect(JSON.stringify(result)).not.toContain('hidden capsule')
      expect(JSON.stringify(result)).not.toContain(tasks[0]!.taskId)
      await conversations().updateOne(
        { sessionId: ctx.sessionId },
        { $set: { avatar: 'owner-bot' } },
      )
      expect(JSON.stringify(await search({ query: 'quarterly' }))).toContain('Quarterly report')
      channels = ['mixed']
      expect((await search({ query: 'quarterly' })).isError).toBe(true)
      channels = []
      expect((await request({ ...select(approved), kind: 'promote' })).status).toBe(200)
      const promoted = await read()
      const file = files.get(`teams/${teamId}/users/${userId}/skills/${promoted.skill}/SKILL.md`)!

      expect(file.body).toContain('method_search')
      expect(file.body).not.toContain('Quarterly report')
      expect(JSON.stringify(await search({ skill: promoted.skill }))).toContain('Quarterly report')
      expect((await request({ ...select(approved), kind: 'withdraw' })).status).toBe(409)
      expect((await request({ ...select(promoted), kind: 'reject' })).status).toBe(200)
      expect(files.size).toBe(0)
      expect((await read()).confirmed).toEqual([])
      expect((await search({ skill: promoted.skill })).structuredContent).toEqual({ methods: [] })
    })

    test('semantic methods need approval and fresh proof, and exact Skill names bypass the encoder', async () => {
      const saved = config.memoryEncoderDir
      const query = 'Consolidar balanços trimestrais'
      const miss = 'Consolidar previsão anual'
      const scores = new Map([
        [query, 0.56],
        [miss, 0.54],
      ])
      const encoded: string[] = []
      let revokeProof = false
      const spy = spyOn(encoder, 'localEncoder').mockReturnValue({
        close: () => undefined,
        async encode(texts: string[]) {
          encoded.push(...texts)
          if (revokeProof && texts.includes(query))
            await db()
              .collection('agent_token_usage')
              .deleteOne({ ...owner, recordId: tasks[0]!.recordId })

          return texts.map((value) => {
            const vector = Array<number>(DIMENSIONS).fill(0)
            const score = scores.get(value) ?? 1

            vector[0] = score
            vector[1] = Math.sqrt(1 - score ** 2)

            return vector
          })
        },
      })

      try {
        config.memoryEncoderDir = '/local/mock'
        const search = await call()

        expect((await search({ query })).structuredContent).toEqual({ methods: [] })
        expect(encoded).toEqual([])
        const approved = await approve()
        const hit = await search({ query })

        expect(hit.structuredContent).toEqual({
          methods: [{ source: 'playbook', revision: 1, text: trial }],
        })
        expect(encoded).toContain(query)
        expect(encoded).toContain(trial)
        expect(encoded.join(' ')).not.toContain('hidden capsule')
        expect((await search({ query: miss })).structuredContent).toEqual({ methods: [] })
        expect((await request({ ...select(approved), kind: 'promote' })).status).toBe(200)
        const { skill } = await read()

        spy.mockClear()
        expect((await search({ skill })).structuredContent).toEqual(hit.structuredContent)
        expect(spy).not.toHaveBeenCalled()
        revokeProof = true
        expect((await search({ query })).structuredContent).toEqual({ methods: [] })
        expect(
          await db()
            .collection('agent_token_usage')
            .countDocuments({ ...owner, recordId: tasks[0]!.recordId }),
        ).toBe(0)
        spy.mockClear()
        expect((await search({ skill })).structuredContent).toEqual({ methods: [] })
        expect(spy).not.toHaveBeenCalled()
      } finally {
        spy.mockRestore()
        config.memoryEncoderDir = saved
      }
    })

    test('concurrent promotions retain one package and paused owners can still withdraw', async () => {
      const approved = await approve()
      const promote = { ...select(approved), kind: 'promote' }
      const pair = await Promise.all([request(promote), request(promote)])

      expect(pair.map((result) => result.status).toSorted((a, b) => a - b)).toEqual([200, 409])
      expect(files.size).toBe(1)
      await updatePreferences(owner, { revision: 0, paused: true })
      const paused = await read()

      expect(paused.text).toBe('')
      expect((await request({ ...select(paused), kind: 'withdraw' })).status).toBe(200)
      expect(files.size).toBe(0)
    })

    test('a previously eligible handler loses access if the task, audience or member changes', async () => {
      await approve()
      const search = await call()
      const query = { query: 'quarterly' }

      await updatePreferences(owner, {
        revision: 0,
        temporaryTask: { id: ctx.sessionId, enabled: true },
      })
      expect((await search(query)).isError).toBe(true)
      await updatePreferences(owner, {
        revision: 1,
        temporaryTask: { id: ctx.sessionId, enabled: false },
      })
      await conversations().updateOne(
        { sessionId: ctx.sessionId },
        { $set: { generalAccess: 'view' } },
      )
      expect((await search(query)).isError).toBe(true)
      await conversations().updateOne(
        { sessionId: ctx.sessionId },
        { $set: { generalAccess: 'none' } },
      )
      await conversations().updateOne(
        { sessionId: tasks[0]!.taskId },
        { $set: { userId: new ObjectId().toHexString() } },
      )
      expect((await search(query)).structuredContent).toEqual({ methods: [] })
      const team = { _id: new ObjectId(teamId) }

      await db()
        .collection('teams')
        .updateOne(team, { $set: { deletedAt: now } })
      try {
        expect((await search(query)).isError).toBe(true)
        expect((await request()).status).toBe(403)
      } finally {
        await db()
          .collection('teams')
          .updateOne(team, { $unset: { deletedAt: '' } })
      }
    })

    test('edits survive a conflicting delete and the method stops immediately', async () => {
      const item = await approve()

      expect((await request({ ...select(item), kind: 'promote' })).status).toBe(200)
      concurrentEdit = true
      expect((await request({ ...select(await read()), kind: 'withdraw' })).status).toBe(200)
      expect((await read()).skill).toBeUndefined()
      expect([...files.values()][0]?.body).toBe('newer edit')
      expect((await read()).approved).toBe(false)
      expect((await (await call())({ query: 'quarterly' })).structuredContent).toEqual({
        methods: [],
      })
    })

    test('edits made before withdrawal detach the receipt without deleting personal edits', async () => {
      const approved = await approve()

      expect((await request({ ...select(approved), kind: 'promote' })).status).toBe(200)
      const promoted = await read()
      const first = [...files.keys()][0]!

      files.set(first, { body: 'user-owned', etag: 'newer' })
      expect((await request({ ...select(promoted), kind: 'withdraw' })).status).toBe(200)
      expect(files.get(first)?.body).toBe('user-owned')
      expect((await read()).skill).toBeUndefined()
      expect((await (await call())({ skill: promoted.skill })).structuredContent).toEqual({
        methods: [],
      })
      const next = await read()

      expect((await request({ ...select(next), kind: 'approve' })).status).toBe(200)
      expect((await request({ ...select(await read()), kind: 'promote' })).status).toBe(200)
      expect((await read()).skill).not.toBe(promoted.skill)
    })

    test('a change during promotion rolls back the file and cannot disclose an old method', async () => {
      const item = await approve()

      duringPut = () => playbooks().updateOne({ _id: book }, { $set: { status: 'rejected' } })
      expect((await request({ ...select(item), kind: 'promote' })).status).toBe(409)
      expect(files.size).toBe(0)
      expect((await (await call())({ query: 'quarterly' })).structuredContent).toEqual({
        methods: [],
      })
    })

    test('Playbook sweep pages at 100, advances past a deleted cursor and wraps', async () => {
      const key = (n: number) => `${teamId}-${String(n).padStart(3, '0')}`
      const missing = new ObjectId().toHexString()

      await decisions().insertMany(
        Array.from({ length: 101 }, (_, n) => ({
          ...owner,
          _id: key(n),
          source: 'playbook' as const,
          memoryId: n < 99 ? book.toHexString() : missing,
          sourceRevision: 1,
          revision: randomUUID(),
          proofs: [],
          skill: { name: key(n), etag: randomUUID(), mutationId: key(n) },
        })),
      )
      await sweepPlaybookMethods()
      expect(await queue().distinct('_id', owner)).toEqual([key(99)])
      await decisions().updateOne({ _id: key(0) }, { $set: { memoryId: missing } })
      await sweepPlaybookMethods()
      expect(await decisions().distinct('_id', { ...owner, memoryId: missing })).toEqual([key(0)])
      expect(await queue().countDocuments(owner)).toBe(2)
      await sweepPlaybookMethods()
      expect(await queue().countDocuments(owner)).toBe(3)
      expect(await decisions().countDocuments(owner)).toBe(98)
      expect(await decisions().countDocuments({ ...owner, memoryId: book.toHexString() })).toBe(98)
    })

    test('pausing, ignoring a case or temporary review does not revoke a Playbook Skill', async () => {
      const item = await approve()

      expect((await request({ ...select(item), kind: 'promote' })).status).toBe(200)
      const active = await decisions().findOne(owner)

      await updatePreferences(owner, { revision: 0, paused: true })
      await sweepPlaybookMethods()
      await updatePreferences(owner, {
        revision: 1,
        paused: false,
        ignoreSource: { id: tasks[0]!.taskId, enabled: true },
      })
      await sweepPlaybookMethods()
      await playbooks().updateOne({ _id: book }, { $set: { status: 'needs_review' } })
      await sweepPlaybookMethods()
      expect(await decisions().findOne(owner)).toEqual(active)
      expect(await queue().countDocuments(owner)).toBe(0)
      expect(files.size).toBe(1)
    })

    for (const action of ['rejected', 'superseded', 'removed', 'revised', 'updated'] as const)
      test(`Playbook ${action} retires only its exact private Skill`, async () => {
        const item = await approve()

        expect((await request({ ...select(item), kind: 'promote' })).status).toBe(200)
        if (action === 'removed') await playbooks().deleteOne({ _id: book })
        else if (action === 'revised')
          await playbooks().updateOne({ _id: book }, { $inc: { revision: 1 } })
        else if (action === 'updated')
          await playbooks().updateOne(
            { _id: book },
            { $set: { updatedAt: new Date(now.getTime() + 1000), 'gene.title': 'Amended' } },
          )
        else await playbooks().updateOne({ _id: book }, { $set: { status: action } })
        const next = action === 'revised' ? await approve() : undefined

        if (next) expect((await request({ ...select(next), kind: 'promote' })).status).toBe(200)
        await Promise.all([sweepPlaybookMethods(), sweepPlaybookMethods()])
        expect(await decisions().findOne({ ...owner, _id: item.id })).toBeNull()
        expect(await queue().countDocuments(owner)).toBe(1)
        expect(attempts).toBe(0)
        await flushRevokedSkills()
        expect(attempts).toBe(1)
        expect(files.size).toBe(next ? 1 : 0)
        if (next)
          expect((await decisions().findOne({ ...owner, _id: next.id }))?.skill).toBeDefined()
      })

    test('a pass cleans up to 20 absent files and account and team erasure drop outstanding receipts', async () => {
      const lifecycle = METHOD_DATA.find((entry) => entry.collection === queueName)!
      const pending = () => ({
        ...owner,
        _id: randomUUID(),
        name: `method-${randomUUID()}`,
        etag: randomUUID(),
        dueAt: new Date(1),
      })

      await queue().insertMany(Array.from({ length: 21 }, pending))
      await flushRevokedSkills()
      expect(await queue().countDocuments(owner)).toBe(1)
      expect(attempts).toBe(0)
      await lifecycle.eraseAccount!(userId)
      expect(await queue().countDocuments(owner)).toBe(0)
      await queue().insertOne(pending())
      await lifecycle.eraseTeam!(teamId)
      expect(await queue().countDocuments(owner)).toBe(0)
    })

    test('an aborted source change keeps its approval and cannot trigger an external delete', async () => {
      const item = await approve()

      expect((await request({ ...select(item), kind: 'promote' })).status).toBe(200)
      const row = await decisions().findOne(owner)

      await expect(
        withTransaction(async (session) => {
          await revokeMemoryMethods(userId, teamId, row!.memoryId, session)
          expect(await queue().countDocuments(owner, { session })).toBe(1)
          expect(await queue().countDocuments(owner)).toBe(0)
          throw new Error('abort transaction')
        }),
      ).rejects.toThrow('abort transaction')
      expect(await decisions().findOne(owner)).toEqual(row)
      expect(await queue().countDocuments(owner)).toBe(0)
      expect(attempts).toBe(0)
      expect(files.size).toBe(1)
    })

    for (const action of ['correct', 'forget'] as const)
      test(`recurring review, approval, pause and transactional ${action} with deferred Skill cleanup`, async () => {
        const controls = resolveRecordsProvider()!.provider.records!.controls!

        await updatePreferences(owner, { revision: 0, reviewEnabled: true })
        const { insertedId } = await db().collection('agent_memories').insertOne({
          teamId,
          scope: 'personal',
          ownerUserId: userId,
          text,
          conversationId: tasks[0]!.taskId,
          createdAt: now,
          updatedAt: now,
        })

        await db()
          .collection('agent_messages')
          .insertMany(
            tasks.slice(0, 2).map((t) => ({
              sessionId: t.taskId,
              userId,
              messageId: randomUUID(),
              index: 1,
              role: 'user',
              createdAt: now,
              parts: [{ type: 'text', text }],
              metadata: {
                version: 1,
                sender: { type: 'user', id: userId, displayName: 'Owner' },
                source: 'nuphos',
                sentAt: now.toISOString(),
              },
            })),
          )
        expect(await read('personal')).toBeUndefined()
        const [review] = await controls.reviews(owner)

        expect(review?.kind).toBe('recurring')
        await controls.decide(owner, review!.id, review!.revision, 'accept')
        await db()
          .collection('agent_messages')
          .updateOne({ sessionId: tasks[2]!.taskId }, { $set: { 'parts.0.text': text } })
        const item = await approve('personal')

        expect((await request({ ...select(item), kind: 'promote' })).status).toBe(200)
        expect(JSON.stringify(await decisions().find(owner).toArray())).not.toContain(text)
        expect(JSON.stringify([...files.values()])).not.toContain(text)
        const search = await call()

        expect(JSON.stringify(await search({ query: 'statements' }))).toContain(text)
        await updatePreferences(owner, { revision: 1, paused: true })
        expect((await search({ query: 'statements' })).isError).toBe(true)
        await updatePreferences(owner, { revision: 2, paused: false })
        const receipt = (await decisions().findOne(owner))!.skill!
        const rewritten = 'Check quarterly reports before drafting'

        unavailable = action === 'correct'
        concurrentEdit = action === 'forget'
        await controls.manage(
          { ...owner, memoryId: insertedId.toHexString(), scope: 'personal' },
          action === 'forget' ? { action, revision: 0 } : { action, revision: 0, text: rewritten },
        )
        expect(attempts).toBe(0)
        expect(files.size).toBe(1)
        const source = await db().collection('agent_memories').findOne({ _id: insertedId })

        if (action === 'forget') expect(source).toHaveProperty('forgottenAt')
        else expect(source?.text).toBe(rewritten)
        expect(await decisions().countDocuments(owner)).toBe(0)
        expect((await search({ query: 'statements' })).structuredContent).toEqual({ methods: [] })
        expect(await queue().findOne(owner)).toEqual({
          ...owner,
          _id: receipt.mutationId,
          name: receipt.name,
          etag: receipt.etag,
          dueAt: expect.any(Date),
        })

        await flushRevokedSkills()
        expect(attempts).toBe(1)
        if (action === 'forget') {
          expect([...files.values()][0]?.body).toBe('newer edit')
        } else {
          expect(await queue().countDocuments(owner)).toBe(1)
          expect(files.size).toBe(1)
          await flushRevokedSkills()
          expect(attempts).toBe(1)
          unavailable = false
          await queue().updateOne(owner, { $set: { dueAt: new Date(1) } })
          await Promise.all([flushRevokedSkills(), flushRevokedSkills()])
          expect(attempts).toBe(2)
          expect(files.size).toBe(0)
        }
        expect(await queue().countDocuments(owner)).toBe(0)
      })
  },
)
