import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import * as admission from '@/lib/agent/run-admission'
import { closeDb, connectDb, db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { users } from '@/lib/identity/shared'
import { preferences, updatePreferences } from '@/mexerica/memory-control/settings'
import { METHOD_DATA } from '@/mexerica/team-data/method-data'

import { indexMethodProposals, methodProposals, methodText } from './proposals'
import { createMethodRoutes } from './routes'
import { listMethods } from './service'
import { decisions } from './store'
import { methodToolModule } from './tools'

import type { openProposal } from './proposals'
import type { AuthVariables } from '@/middleware/auth'

const userId = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const owner = { userId, teamId }
const now = new Date()
const tasks = Array.from({ length: 3 }, () => ({ taskId: randomUUID(), recordId: randomUUID() }))
const rules = ['Compare the totals with last month.', 'List the differences before the summary.']
const draft = { title: 'Monthly close', summary: 'When closing the month.', rules }
const conversations = () => db().collection('agent_conversations')

let sessionId = ''
let turn = 0
let run: { mockRestore(): void } | undefined

const app = new Hono<{ Variables: AuthVariables }>()

app.use('*', async (c, next) => {
  c.set('userId', c.req.header('as') ?? userId)
  c.set('sessionId', 'human')
  if (c.req.header('agent')) c.set('agentRun', true)
  await next()
})
app.onError((error, c) => {
  if (error instanceof AppError) return c.json({ error: error.code }, error.status)
  throw error
})
app.route('/agent', createMethodRoutes())

type Open = Awaited<ReturnType<typeof openProposal>>

async function open(session = sessionId, headers: Record<string, string> = {}) {
  const res = await app.request(`/agent/method-proposals/${session}?teamId=${teamId}`, { headers })

  return { status: res.status, proposal: ((await res.json()) as { proposal?: Open }).proposal }
}

async function shown() {
  const { proposal } = await open()

  if (!proposal) throw new Error('No open proposal')

  return proposal
}

const answer = (
  { id, revision }: { id: string; revision: number },
  accept: boolean,
  headers: Record<string, string> = {},
) =>
  app.request(`/agent/method-proposals/${id}/answer?teamId=${teamId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ revision, accept }),
  })

const change = (cmd: unknown) =>
  app.request(`/agent/memory-methods?teamId=${teamId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(cmd),
  })

/** A new signed-in turn in the conversation, and the tool as that turn sees it. */
async function nextTurn(session = sessionId) {
  const turnKey = `turn-${++turn}`

  await conversations().updateOne(
    { sessionId: session },
    {
      $set: {
        claudeCodePreviewContext: {
          activeTurnOrigin: 'user',
          activeTurnKey: turnKey,
          ownerRequestId: 'human',
          notebookSource: { streamId: 's', messageId: 'human' },
        },
      },
    },
  )
  const ctx = {
    ...owner,
    sessionId: session,
    turnKey,
    turnOrigin: 'user' as const,
    locale: 'pt-BR',
  }
  const tool = (await methodToolModule(ctx)).handlers(ctx).method_propose

  return async (input: unknown = draft) => {
    if (!tool) return 'absent'
    const text = JSON.stringify(await tool(input as Record<string, unknown>))

    return /SHOWN|MERGED|ALREADY|FULL/u.exec(text)?.[0] ?? 'refused'
  }
}

const conversation = (id: string) => ({
  ...owner,
  sessionId: id,
  title: 'Private',
  metadata: { source: 'app' },
  generalAccess: 'none',
  lastActiveAt: now,
  createdAt: now,
  firstMessage: '',
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('ways of working offered in the chat', () => {
  beforeAll(async () => {
    await connectDb()
    await indexMethodProposals()
    run = spyOn(admission, 'activeRunForSession').mockImplementation(async () => ({
      streamId: 's',
      actorUserId: userId,
      startedAt: '',
      channelIds: [],
    }))
    await users().insertMany(
      [userId, other].map((id) => ({
        _id: new ObjectId(id),
        name: 'Person',
        username: id,
        email: `${id}@example.invalid`,
        language: 'en' as const,
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })),
    )
    await db()
      .collection('teams')
      .insertOne({
        _id: new ObjectId(teamId),
        ownerID: new ObjectId(userId),
        createdAt: now,
        members: [userId, other].map((id) => ({
          userId: new ObjectId(id),
          role: 'VIEWER',
          joinedAt: now,
        })),
      })
  })
  afterAll(async () => {
    run?.mockRestore()
    await db()
      .collection('teams')
      .deleteOne({ _id: new ObjectId(teamId) })
    await users().deleteMany({ _id: { $in: [new ObjectId(userId), new ObjectId(other)] } })
    await closeDb()
  })
  beforeEach(async () => {
    sessionId = randomUUID()
    await conversations().insertMany([
      conversation(sessionId),
      ...tasks.map((t) => conversation(t.taskId)),
    ])
  })
  afterEach(async () => {
    for (const name of [
      'agent_conversations',
      'agent_token_usage',
      'agent_memories',
      'mexerica_memory_methods',
      'mexerica_memory_reviews',
      'mexerica_memory_controls',
      'mexerica_method_proposals',
    ])
      await db().collection(name).deleteMany({ teamId })
    await db().collection('agent_messages').deleteMany({ userId })
  })

  test('shows once, joins a new rule to the open question and never repeats a known one', async () => {
    const offer = await nextTurn()

    expect(await offer()).toBe('SHOWN')
    expect(await offer({ ...draft, rules: [`  ${rules[0]!.toUpperCase()} `.trim()] })).toBe(
      'ALREADY',
    )
    expect(await shown()).toMatchObject({ revision: 1, origin: 'chat', ...draft })
    expect(await offer({ ...draft, title: 'Close', rules: [rules[0], 'Save the file.'] })).toBe(
      'MERGED',
    )
    expect(await shown()).toMatchObject({
      revision: 2,
      title: 'Close',
      rules: [...rules, 'Save the file.'],
    })
    expect(await methodProposals().countDocuments(owner)).toBe(1)
    const many = Array.from({ length: 12 }, (_, i) => `Extra rule number ${i}`)

    expect(await offer({ ...draft, rules: many })).toBe('FULL')
  })

  test('two offers at the same time make one question with both rules', async () => {
    const offer = await nextTurn()
    const results = await Promise.all([
      offer({ ...draft, rules: [rules[0]] }),
      offer({ ...draft, rules: [rules[1]] }),
    ])

    expect(results.toSorted((a, b) => a.localeCompare(b))).toEqual(['MERGED', 'SHOWN'])
    expect((await shown()).rules.toSorted((a, b) => a.localeCompare(b))).toEqual(rules)
  })

  test('accepting makes one candidate with no confirmation, no memory and no Skill', async () => {
    await (
      await nextTurn()
    )()
    expect((await listMethods(owner)).items).toEqual([])
    const proposal = await shown()
    const replies = await Promise.all([answer(proposal, true), answer(proposal, true)])

    expect(replies.map((r) => r.status)).toEqual([200, 200])
    expect((await answer(proposal, true)).status).toBe(200)
    expect((await answer(proposal, false)).status).toBe(409)
    expect((await open()).proposal).toBeNull()
    const { items } = await listMethods(owner)

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      source: 'personal',
      origin: 'chat',
      title: draft.title,
      text: methodText(rules),
      confirmed: [],
      approved: false,
      unavailable: false,
    })
    expect(items[0]!.skill).toBeUndefined()
    expect(await decisions().countDocuments(owner)).toBe(0)
    expect(await db().collection('agent_memories').countDocuments({ teamId })).toBe(0)
    expect(
      (await change({ kind: 'approve', id: items[0]!.id, revision: items[0]!.revision })).status,
    ).toBe(409)
  })

  test('a candidate from the chat still needs the three confirmations, and can be removed', async () => {
    await (
      await nextTurn()
    )()
    await answer(await shown(), true)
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
          parts: [{ type: 'text', text: `Close March.\n${methodText(rules)}` }],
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
        tasks.map(({ taskId, recordId }) => ({
          ...owner,
          recordId,
          sessionId: taskId,
          actorUserId: userId,
          turnSource: 'app',
          operation: 'agent.turn',
          source: 'agent-runtime',
          kind: 'step_total',
          finishReason: 'end_turn',
          tokens: { outputTokens: 20 },
          createdAt: now,
        })),
      )
    const current = async () => {
      const [item] = (await listMethods(owner)).items

      return { id: item!.id, revision: item!.revision }
    }

    for (const [i, task] of tasks.entries()) {
      expect((await change({ kind: 'approve', ...(await current()) })).status).toBe(409)
      expect(
        (await change({ kind: 'confirm', attested: true, ...task, ...(await current()) })).status,
      ).toBe(200)
      expect((await listMethods(owner)).items[0]!.confirmed).toHaveLength(i + 1)
    }
    expect((await change({ kind: 'approve', ...(await current()) })).status).toBe(200)
    expect((await listMethods(owner)).items[0]!.approved).toBe(true)
    expect((await change({ kind: 'remove', ...(await current()) })).status).toBe(200)
    expect((await listMethods(owner)).items).toEqual([])
    expect(await decisions().countDocuments(owner)).toBe(0)
    expect((await methodProposals().findOne(owner))!.rules).toEqual([])
    expect(await (await nextTurn())()).toBe('ALREADY')
  })

  test('the person accepts exactly the text they saw', async () => {
    const offer = await nextTurn()

    await offer()
    const seen = await shown()

    await offer({ ...draft, rules: ['Send it to everyone.'] })
    expect((await answer(seen, true)).status).toBe(409)
    expect((await answer(seen, false)).status).toBe(409)
    expect((await listMethods(owner)).items).toEqual([])
    expect((await answer(await shown(), true)).status).toBe(200)
  })

  test('an expired question is gone before the database clears it, and its screen answers nothing', async () => {
    const offer = await nextTurn()

    await offer()
    const old = await shown()

    await methodProposals().updateOne(
      { _id: old.id },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    )
    expect((await open()).proposal).toBeNull()
    expect((await answer(old, true)).status).toBe(409)
    expect((await listMethods(owner)).items).toEqual([])
    expect(await offer()).toBe('SHOWN')
    const next = await shown()

    expect(next.revision).toBe(old.revision)
    expect(next.id).not.toBe(old.id)
    expect((await answer(old, true)).status).toBe(404)
    expect((await answer(next, true)).status).toBe(200)
  })

  test('refusing drops the text and quiets the same rules everywhere', async () => {
    const offer = await nextTurn()

    await offer()
    expect((await answer(await shown(), false)).status).toBe(200)
    const row = (await methodProposals().findOne(owner))!

    expect(row).toMatchObject({ state: 'dismissed', rules: [] })
    expect(row.title ?? row.summary ?? row.expiresAt).toBeUndefined()
    expect((await listMethods(owner)).items).toEqual([])
    expect(await offer({ ...draft, rules: ['Another one in the same turn.'] })).toBe('ALREADY')
    expect(await (await nextTurn(tasks[0]!.taskId))()).toBe('ALREADY')
    for (const rule of ['Second rule to refuse.', 'Third rule to refuse.']) {
      expect(await (await nextTurn())({ ...draft, rules: [rule] })).toBe('SHOWN')
      await answer(await shown(), false)
    }
    expect(await (await nextTurn())({ ...draft, rules: ['Fourth rule.'] })).toBe('ALREADY')
  })

  test('refuses secrets, hidden characters, long text and unknown fields', async () => {
    const offer = await nextTurn()
    const secret = `ghp_${'a1B2'.repeat(9)}`

    for (const input of [
      { ...draft, rules: [`Use ${secret} to sign in.`] },
      ...['\u200b', '\u202e', '\n', '\u0000'].map((ch) => ({ ...draft, rules: [`a${ch}b`] })),
      { ...draft, title: 'x'.repeat(81) },
      { ...draft, rules: [] },
      { ...draft, scope: 'team' },
      { title: draft.title },
    ])
      expect(await offer(input)).toBe('refused')
    expect(await methodProposals().countDocuments(owner)).toBe(0)
  })

  test('is not offered outside the private turn of its owner', async () => {
    for (const fields of [
      { generalAccess: 'view' },
      { participantIds: [other] },
      { kind: 'channel' },
      { external: 'slack' },
    ]) {
      const id = randomUUID()

      await conversations().insertOne({ ...conversation(id), ...fields })
      expect(await (await nextTurn(id))()).toBe('absent')
    }
    const late = await nextTurn()

    await conversations().updateOne({ sessionId }, { $set: { generalAccess: 'view' } })
    expect(await late()).toBe('refused')
  })

  test('only the signed-in owner reads or answers it', async () => {
    await (
      await nextTurn()
    )()
    const proposal = await shown()

    expect((await open(sessionId, { as: other })).proposal).toBeNull()
    expect((await answer(proposal, true, { as: other })).status).toBe(404)
    expect((await open(sessionId, { agent: 'yes' })).status).toBe(403)
    expect((await answer(proposal, true, { agent: 'yes' })).status).toBe(403)
    expect((await open(tasks[0]!.taskId)).proposal).toBeNull()
    expect((await shown()).id).toBe(proposal.id)
  })

  test('a pause or a temporary task hides the question and refuses the click', async () => {
    const offer = await nextTurn()

    await offer()
    const proposal = await shown()

    await updatePreferences(owner, {
      revision: 0,
      temporaryTask: { id: sessionId, enabled: true },
    })
    expect((await open()).proposal).toBeNull()
    expect((await answer(proposal, true)).status).toBe(409)
    expect(await offer({ ...draft, rules: ['Something else.'] })).toBe('refused')
    await updatePreferences(owner, {
      revision: 1,
      temporaryTask: { id: sessionId, enabled: false },
    })
    expect((await answer(proposal, true)).status).toBe(200)
    await updatePreferences(owner, { revision: 2, paused: true })
    expect((await listMethods(owner)).items).toEqual([])
    expect((await preferences(owner)).reviewEnabled).toBe(false)
  })

  test('erasing the account or the team takes every proposal', async () => {
    const entry = METHOD_DATA.find((e) => e.collection === 'mexerica_method_proposals')!

    await (
      await nextTurn()
    )()
    await entry.eraseAccount!(userId)
    expect(await methodProposals().countDocuments(owner)).toBe(0)
    await (
      await nextTurn()
    )()
    await entry.eraseTeam!(teamId)
    expect(await methodProposals().countDocuments(owner)).toBe(0)
  })
})
