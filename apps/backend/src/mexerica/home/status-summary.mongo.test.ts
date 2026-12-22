// MEP-1573: the team status facts against a real MongoDB, with fictitious people.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { agentRuns } from '@/lib/agent/run-admission'
import { agentTokenUsage } from '@/lib/agent/token-usage'
import { closeDb, connectDb } from '@/lib/db'

import { buildStatusSummary } from './status-summary'

import type { StatusReaders } from './status-summary'
import type { AgentRun } from '@/routes/agent/types'

const TEAM = new ObjectId().toHexString()
const ANA = new ObjectId().toHexString()
const BRUNO = new ObjectId().toHexString()
const NOW = new Date('2026-12-21T04:00:00Z')
const START = new Date(NOW.getTime() - 7 * 86_400_000)
const ms = (at: Date, delta: number) => new Date(at.getTime() + delta)
const sid = (name: string) => `${TEAM}-${name}`
const build = (viewer: string, readers?: Partial<StatusReaders>) =>
  buildStatusSummary({ teamId: TEAM, viewerId: viewer }, { now: () => NOW, readers })

let seq = 0
const next = () => {
  seq += 1

  return seq
}
const conversation = (userId: string, over: Record<string, unknown> = {}) => ({
  sessionId: sid(`c${String(next())}`),
  teamId: TEAM,
  userId,
  title: 'Demo',
  generalAccess: 'view',
  ...over,
})
const done = (at: Date) => ({ taskReport: { id: 'r', status: 'done', summary: 's', at } })
const question = (over: Record<string, unknown> = {}) => ({
  id: `q${String(next())}`,
  status: 'open',
  askedAt: START,
  ...over,
})
const live = (sessionId: string, userId: string) =>
  agentRuns.set(sessionId, {
    key: sessionId,
    streamId: sessionId,
    sessionId,
    userId,
    done: false,
  } as AgentRun)
const usage = (sessionId: string, modelId: string, at = ms(NOW, -1000)) =>
  ['step_total', 'input', 'output'].map((kind) => ({
    recordId: new ObjectId().toHexString(),
    sessionId,
    userId: ANA,
    teamId: TEAM,
    operation: 'agent.turn',
    source: 'agent-runtime' as const,
    accounting: 'upstream_reported' as const,
    provider: 'anthropic',
    modelId,
    createdAt: at,
    kind,
    tokens: { totalTokens: 100, inputTokens: 90, outputTokens: 10 },
  }))

const reset = async () => {
  agentRuns.clear()
  await agentConversations().deleteMany({
    $or: [{ teamId: TEAM }, { userId: { $in: [ANA, BRUNO] } }],
  })
  await agentTokenUsage().deleteMany({ teamId: TEAM })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('status summary in Mongo', () => {
  beforeAll(async () => {
    await connectDb()
  })
  afterEach(reset)
  afterAll(async () => {
    await reset()
    await closeDb()
  })

  test('an empty team reports known zeros, nothing invented', async () => {
    const summary = await build(ANA)

    expect(summary.facts).toEqual({
      questionsWaitingForYou: 0,
      tasksDone: 0,
    })
    expect(summary.asOf).toBe('2026-12-21T04:00:00.000Z')
    expect(summary.windowStart).toBe('2026-12-14T04:00:00.000Z')
  })

  test('a reader that is unavailable leaves only its own fact out', async () => {
    const { facts } = await build(ANA, { questionsWaitingForYou: async () => undefined })

    expect('questionsWaitingForYou' in facts).toBe(false)
    expect(facts.tasksDone).toBe(0)
  })

  test('the window is [start, asOf): its start counts, just before it and asOf onward do not', async () => {
    await agentConversations().insertMany([
      conversation(ANA, done(START)),
      conversation(ANA, done(ms(START, -1))),
      conversation(ANA, done(ms(NOW, -1))),
      conversation(ANA, done(NOW)),
      conversation(ANA, done(ms(NOW, 1))),
    ] as never)

    expect((await build(ANA)).facts.tasksDone).toBe(2)
  })

  test('a task reported done and also merged counts once', async () => {
    await agentConversations().insertOne(
      conversation(ANA, {
        ...done(ms(NOW, -1000)),
        taskCompletion: { mergedAt: ms(NOW, -500) },
      }) as never,
    )

    expect((await build(ANA)).facts.tasksDone).toBe(1)
  })

  test('a Slack record is counted for no one, not even its owner', async () => {
    const slack = conversation(BRUNO, {
      external: 'slack',
      ...done(ms(NOW, -1000)),
      inputRequests: [question()],
    })

    await agentConversations().insertOne(slack as never)
    live(slack.sessionId, BRUNO)

    expect((await build(ANA)).facts).toMatchObject({ tasksDone: 0 })
    expect((await build(BRUNO)).facts).toMatchObject({
      tasksDone: 0,
      questionsWaitingForYou: 0,
    })
  })

  test('a private conversation another member was invited to counts for the guest', async () => {
    const invited = conversation(BRUNO, {
      generalAccess: 'none',
      participantIds: [ANA],
      ...done(ms(NOW, -1000)),
    })

    await agentConversations().insertOne(invited as never)

    expect((await build(ANA)).facts.tasksDone).toBe(1)
  })

  test('the window is rolling and in UTC, whatever the local zone', async () => {
    const later = new Date('2026-12-21T23:30:00-03:00')
    const summary = await buildStatusSummary(
      { teamId: TEAM, viewerId: ANA },
      { now: () => later, readers: {} },
    )

    expect(summary.asOf).toBe('2026-12-22T02:30:00.000Z')
    expect(summary.windowStart).toBe('2026-12-15T02:30:00.000Z')
  })

  test('another member’s private conversation counts only for its owner', async () => {
    const secret = conversation(BRUNO, { generalAccess: 'none', ...done(ms(NOW, -1000)) })

    await agentConversations().insertMany([
      secret,
      conversation(BRUNO, { generalAccess: 'view', ...done(ms(NOW, -1000)) }),
    ] as never)
    live(secret.sessionId, BRUNO)

    const forAna = (await build(ANA)).facts
    const forBruno = (await build(BRUNO)).facts

    expect(forAna).toMatchObject({ tasksDone: 1 })
    expect(forBruno).toMatchObject({ tasksDone: 2 })
  })

  test('runs in progress never become a fact, not even in the viewer’s own conversation', async () => {
    const mine = conversation(ANA)

    await agentConversations().insertOne(mine as never)
    live(mine.sessionId, ANA)

    expect(Object.keys((await build(ANA)).facts)).not.toContain('runningNow')
  })

  test('snoozed and setup-preference questions are not counted', async () => {
    await agentConversations().insertMany([
      conversation(ANA, {
        inputRequests: [
          question(),
          question({ snoozedUntil: ms(NOW, 60_000) }),
          question({ snoozedUntil: ms(NOW, -60_000) }),
        ],
      }),
      conversation(ANA, {
        botOnboarding: 'active',
        inputRequests: [question({ category: 'preference' }), question()],
      }),
      conversation(BRUNO, { inputRequests: [question()] }),
    ] as never)

    expect((await build(ANA)).facts.questionsWaitingForYou).toBe(3)
  })

  test('archived conversations are ignored', async () => {
    const archived = conversation(ANA, {
      archivedAt: START,
      inputRequests: [question()],
      ...done(ms(NOW, -1000)),
    })

    await agentConversations().insertMany([
      archived,
      conversation(ANA, { memberArchivedAt: { [ANA]: START }, ...done(ms(NOW, -1000)) }),
    ] as never)
    live(archived.sessionId, ANA)

    expect((await build(ANA)).facts).toMatchObject({
      tasksDone: 0,
      questionsWaitingForYou: 0,
    })
  })

  test('team usage never turns into a spend fact', async () => {
    const chat = conversation(ANA)

    await agentConversations().insertOne(chat as never)
    await agentTokenUsage().insertMany(usage(chat.sessionId, 'claude-haiku-4-5') as never)

    expect(Object.keys((await build(ANA)).facts)).not.toContain('spentUsd')
  })

  test('conversations Ana cannot read change none of her facts', async () => {
    const mine = conversation(ANA, { ...done(ms(NOW, -1000)), inputRequests: [question()] })
    const running = conversation(ANA)

    await agentConversations().insertMany([mine, running] as never)
    live(running.sessionId, ANA)
    const before = (await build(ANA)).facts

    const hidden = [
      ...Array.from({ length: 2500 }, () =>
        conversation(BRUNO, {
          generalAccess: 'none',
          ...done(ms(NOW, -1000)),
          inputRequests: [question()],
        }),
      ),
      conversation(ANA, {
        external: 'slack',
        ...done(ms(NOW, -1000)),
        inputRequests: [question()],
      }),
      conversation(BRUNO, { external: 'slack', generalAccess: 'view', ...done(ms(NOW, -1000)) }),
      conversation(ANA, { teamId: new ObjectId().toHexString(), ...done(ms(NOW, -1000)) }),
    ]

    await agentConversations().insertMany(hidden as never)
    for (const chat of hidden) live(chat.sessionId, chat.userId)

    expect(before).toEqual({ questionsWaitingForYou: 1, tasksDone: 1 })
    expect((await build(ANA)).facts).toEqual(before)
  })
})
