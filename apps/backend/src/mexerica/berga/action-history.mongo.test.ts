// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The history against a real MongoDB: who sees what, what never passes for done, and the pages.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import { mongoStore, pluginPlans } from '../plugins/store'

import { autopilotAudit, recordAutopilotAudit } from './autopilot-audit'
import { recordScheduleEvent } from './autopilot-schedule-events'
import { bergaRequests } from './dispatch-store'
import { proposals } from './proposal-store'
import { createBergaRoutes } from './routes'

import type { HistoryPage } from './action-history'
import type { AutopilotAuditOutcome } from './autopilot-audit'
import type { AutopilotDeliveryMode } from './autopilot-types'
import type { BergaRequestDoc, StoredStep } from './dispatch-store'
import type { RecordPlan, Step } from '../plugins/contract'
import type { TeamAuthVariables } from '@/middleware/auth'

const id = () => new ObjectId().toHexString()
const TEAM = id()
const OTHER_TEAM = id()
const USER = id()
const TEAMMATE = id()
const INBOX = randomUUID()
const scope = { teamId: TEAM, userId: USER }
const everyone = [scope, { teamId: TEAM, userId: TEAMMATE }, { teamId: OTHER_TEAM, userId: USER }]
const oldKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const DAY = 86_400_000
const start = Date.now() - DAY
const minutes = (count: number) => new Date(start + count * 60_000)

let members = new Set([USER, TEAMMATE])

useIdentity({
  getTeamMembership: (userId: string) =>
    Promise.resolve(members.has(userId) ? { role: 'MEMBER' } : null),
})

async function read(query: Record<string, string> = {}, who = scope) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('sessionId', 'human')
    c.set('userId', who.userId)
    c.set('teamId', who.teamId)
    await next()
  })
  app.route('/berga', createBergaRoutes())
  const search = new URLSearchParams({
    since: new Date(start - 6 * DAY).toISOString(),
    ...query,
  })

  return app.request(`/berga/history?${search.toString()}`)
}
const page = async (query?: Record<string, string>, who?: typeof scope) => {
  const response = await read(query, who)

  expect(response.status).toBe(200)

  return (await response.json()) as HistoryPage
}

const reply = (
  outcome: AutopilotAuditOutcome,
  at: Date,
  {
    who = scope,
    mode = 'assisted',
    proposalId = randomUUID(),
  }: { who?: typeof scope; mode?: AutopilotDeliveryMode; proposalId?: string } = {},
) =>
  recordAutopilotAudit(
    who,
    {
      proposalId,
      sessionId: randomUUID(),
      lastHumanMessageId: 'message',
      taskTitle: `Reply ${outcome}`,
      mode,
      outcome,
      reasonCode: 'unclear',
    },
    at,
  )

async function delegate(
  steps: Partial<StoredStep>[],
  { who = scope, turnKey = randomUUID() }: { who?: typeof scope; turnKey?: string } = {},
) {
  const last = steps.at(-1)?.finishedAt ?? minutes(0)

  await bergaRequests().insertOne({
    _id: randomUUID(),
    ...who,
    originSessionId: 'berga',
    turnKey,
    stepsHash: 'hash',
    locale: 'pt-BR',
    title: 'Request',
    status: 'done',
    steps: steps.map((step, index) => ({
      index,
      botId: INBOX,
      title: 'Step',
      prompt: 'private prompt',
      dependsOn: [],
      key: randomUUID(),
      sessionId: randomUUID(),
      status: 'done' as const,
      startedAt: minutes(0),
      ...step,
    })),
    createdAt: minutes(0),
    updatedAt: last,
    deadlineAt: last,
  } satisfies BergaRequestDoc)
}

async function send(
  steps: Partial<Step>[],
  at: Date,
  { who = scope, ...extra }: Partial<RecordPlan> & { who?: typeof scope } = {},
) {
  await mongoStore.create(who, {
    id: randomUUID(),
    revision: randomUUID(),
    sessionId: 'chat',
    botId: INBOX,
    project: 'checkout',
    state: 'closed',
    steps: steps.map((step) => ({
      destination: randomUUID(),
      prompt: 'Fix checkout\nwith details',
      result: false,
      label: 'Capy · Checkout',
      status: 'completed' as const,
      ...step,
    })),
    versions: steps.map(() => 'v1'),
    createdAt: at.toISOString(),
    approvedAt: at.getTime(),
    ...extra,
  })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('BERGA action history', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'aa'.repeat(32)
    await connectDb()
    await agentConversations().insertOne({
      ...scope,
      sessionId: INBOX,
      title: 'Inbox',
      avatar: '05-rembrandt',
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    })
  })
  beforeEach(async () => {
    members = new Set([USER, TEAMMATE])
    for (const who of everyone) {
      await autopilotAudit().deleteMany(who)
      await bergaRequests().deleteMany(who)
      await proposals().deleteMany(who)
      await pluginPlans().deleteMany(who)
    }
  })
  afterAll(async () => {
    if (oldKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = oldKey
    await agentConversations().deleteMany({ teamId: TEAM })
    await closeDb()
  })

  test('joins the three records newest first and never carries prompts beyond the first line', async () => {
    await reply('sent_auto', minutes(3), { mode: 'auto' })
    await delegate([{ title: 'Read invoices', finishedAt: minutes(2), prepared: true }])
    await send([{}], minutes(1), { sentByRule: true })
    const { entries, unavailable, nextCursor, bots, retentionDays } = await page()

    expect(entries).toMatchObject([
      { kind: 'reply', outcome: 'done', approval: 'rule', detail: 'sent_auto' },
      { kind: 'delegation', outcome: 'done', approval: 'chat', botName: 'Inbox' },
      {
        kind: 'plugin',
        outcome: 'done',
        approval: 'rule',
        title: 'Fix checkout',
        service: 'Capy',
        project: 'checkout',
      },
    ])
    expect(JSON.stringify(entries)).not.toContain('private prompt')
    expect(JSON.stringify(entries)).not.toContain('with details')
    expect({ unavailable, nextCursor }).toEqual({ unavailable: [], nextCursor: null })
    expect(bots).toEqual([{ botId: INBOX, name: 'Inbox' }])
    expect(retentionDays).toEqual({ reply: 90, plugin: 7, change: 30 })
  })

  test('schedule events kept in the same log are not replies', async () => {
    await reply('sent_auto', minutes(1), { mode: 'auto' })
    await recordScheduleEvent(scope, { event: 'paused_unread', unread: 5 }, minutes(2))
    const { entries, unavailable } = await page()

    expect(entries).toMatchObject([{ kind: 'reply', detail: 'sent_auto' }])
    expect(entries).toHaveLength(1)
    expect(unavailable).toEqual([])
  })

  test('each person sees only their own records of this team', async () => {
    for (const [index, who] of everyone.entries()) {
      await reply('sent_assisted', minutes(index), { who })
      await delegate([{ title: `Of ${String(index)}`, finishedAt: minutes(index) }], { who })
      await send([{ prompt: `Of ${String(index)}` }], minutes(index), { who })
    }
    for (const [index, who] of everyone.entries()) {
      const { entries } = await page({}, who)

      expect(entries).toHaveLength(3)
      for (const entry of entries) expect(entry.at).toBe(minutes(index).toISOString())
    }
    expect((await page({}, everyone[1])).bots).toEqual([])
    members = new Set([TEAMMATE])
    expect((await read()).status).toBe(403)
  })

  test('nothing unconfirmed, refused or failed passes for done', async () => {
    const replies: [AutopilotAuditOutcome, string][] = [
      ['timed_out', 'unconfirmed'],
      ['refused_busy', 'refused'],
      ['refused_policy', 'refused'],
      ['failed_delivery', 'failed'],
    ]

    for (const [outcome] of replies) await reply(outcome, minutes(1))
    const { entries: replied } = await page({ kind: 'reply' })

    expect(Object.fromEntries(replied.map((entry) => [entry.detail, entry.outcome]))).toEqual(
      Object.fromEntries(replies),
    )

    await delegate(
      (['ready', 'blocked', 'failed', 'stopped', 'skipped', 'running', 'pending'] as const).map(
        (status) => ({
          status,
          title: status,
          ...(status === 'blocked' ? { outcome: { kind: 'incomplete' } as never } : {}),
          reasonCode: 'run_crashed' as const,
        }),
      ),
    )
    const { entries: delegated } = await page({ kind: 'delegation' })

    expect(Object.fromEntries(delegated.map((entry) => [entry.title, entry.outcome]))).toEqual({
      ready: 'review',
      blocked: 'incomplete',
      failed: 'failed',
      stopped: 'stopped',
      skipped: 'skipped',
      running: 'running',
    })

    await send(
      [
        { prompt: 'unknown', status: 'unknown' },
        { prompt: 'blocked', status: 'cancelled' },
        {
          prompt: 'lost',
          status: 'cancelled',
          remote: { id: 'remote', status: 'running' },
        },
        { prompt: 'failed', status: 'failed' },
      ],
      minutes(2),
    )
    await send([{ prompt: 'declined', status: 'cancelled' }], minutes(2), {
      state: 'cancelled',
      approvedAt: undefined,
    })
    await send([{ prompt: 'draft', status: 'draft' }], new Date(), {
      state: 'draft',
      approvedAt: undefined,
    })
    const { entries: sent } = await page({ kind: 'plugin' })

    expect(Object.fromEntries(sent.map((entry) => [entry.title, entry.outcome]))).toEqual({
      unknown: 'unconfirmed',
      blocked: 'refused',
      lost: 'unconfirmed',
      failed: 'failed',
      declined: 'declined',
    })
    expect(sent.find((entry) => entry.title === 'declined')?.approval).toBeUndefined()
  })

  test('says who approved a delegation, and nothing once its proposal is gone', async () => {
    const keys = ['a', 'b', 'c', 'd'].map((letter) => letter.repeat(64))

    for (const [index, automatic] of [false, true].entries())
      await proposals().insertOne({
        _id: keys[index]!,
        ...scope,
        locale: 'pt-BR',
        originSessionId: 'berga',
        automatic,
        action: { kind: 'handoff', botId: INBOX, title: 'Step', prompt: 'x' },
        name: 'Inbox',
        newBotId: INBOX,
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + DAY),
      })
    // Another person's proposal with that id says nothing about this one.
    await proposals().insertOne({
      _id: keys[3]!,
      teamId: TEAM,
      userId: TEAMMATE,
      locale: 'pt-BR',
      originSessionId: 'berga',
      action: { kind: 'handoff', botId: INBOX, title: 'Step', prompt: 'x' },
      name: 'Inbox',
      newBotId: INBOX,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + DAY),
    })
    for (const [index, turnKey] of keys.entries())
      await delegate([{ title: String(index), finishedAt: minutes(index) }], { turnKey })
    const { entries } = await page()

    expect(entries.map((entry) => [entry.title, entry.approval])).toEqual([
      ['3', undefined],
      ['2', undefined],
      ['1', 'rule'],
      ['0', 'person'],
    ])
  })

  test('filters by period, Bot and kind', async () => {
    const OTHER_BOT = randomUUID()

    await reply('sent_assisted', new Date(start - 3 * DAY))
    await reply('sent_assisted', minutes(1))
    await delegate([
      { title: 'mine', finishedAt: minutes(2) },
      { title: 'theirs', botId: OTHER_BOT, finishedAt: minutes(2) },
    ])
    await send([{}], minutes(3))
    const kinds = async (query: Record<string, string>) =>
      (await page(query)).entries.map((entry) => entry.kind)

    expect(await kinds({ since: minutes(0).toISOString() })).toHaveLength(4)
    expect(await kinds({ bot: INBOX })).toEqual(['plugin', 'delegation'])
    expect(await kinds({ bot: OTHER_BOT })).toEqual(['delegation'])
    expect(await kinds({ bot: 'berga' })).toEqual(['reply', 'reply'])
    expect(await kinds({ bot: 'berga', kind: 'plugin' })).toEqual([])
    expect(await kinds({ kind: 'plugin' })).toEqual(['plugin'])
    for (const bad of [{ since: 'x' }, { kind: 'audit' }, { cursor: 'x' }, { user: TEAMMATE }])
      expect((await read(bad as never)).status).toBe(400)
  })

  test('pages through equal times without losing or repeating a line', async () => {
    await delegate(Array.from({ length: 50 }, () => ({ finishedAt: minutes(1) })))
    await send(
      Array.from({ length: 45 }, () => ({})),
      minutes(1),
    )
    const proposalId = randomUUID()

    for (const minute of [1, 2]) await reply('refused_busy', minutes(minute), { proposalId })
    const seen: string[] = []
    let cursor: string | null = null

    do {
      const next: HistoryPage = await page(cursor ? { cursor } : {})

      seen.push(...next.entries.map((entry) => entry.id))
      cursor = next.nextCursor
    } while (cursor)
    expect(seen).toHaveLength(96)
    expect(new Set(seen).size).toBe(96)
  })

  test('names a record it could not read, and fails when none could be', async () => {
    await reply('sent_assisted', minutes(1))
    const broken = spyOn(mongoStore, 'plans').mockRejectedValue(new Error('down'))

    try {
      expect(await page()).toMatchObject({ unavailable: ['plugin'], entries: [{ kind: 'reply' }] })
      expect((await read({ kind: 'plugin' })).status).toBe(503)
    } finally {
      broken.mockRestore()
    }
  })
})
