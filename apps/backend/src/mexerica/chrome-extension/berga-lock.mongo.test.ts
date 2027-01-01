// What a Task read in the person's Chrome goes on to BERGA with the mark, and stays out of her lists on a
// model that may train on it. Real MongoDB: runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { createCoordinationTools } from '@/lib/agent/tools-coordination'
import { closeDb, connectDb, db } from '@/lib/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useMemoryAudience } from '@/lib/test/doubles/memory-audience'
import { deliverBergaReport, setupBergaDispatch } from '@/mexerica/berga/dispatch'
import { bergaRequests } from '@/mexerica/berga/dispatch-store'
import { registerBerga } from '@/mexerica/berga/routes'
import { leaderTools } from '@/mexerica/berga/tools'
import { mergeToolHandlers } from '@/lib/claude-code-preview/preview-tool-context'

import { markChromeRead } from './model-lock'
import { FREE, PAID } from './model-lock.fixture'

import type { AgentConversation } from '@/lib/agent/db'
import type { BergaRequestDoc } from '@/mexerica/berga/dispatch-store'
import type { TaskReport } from '@/lib/agent/task-reports'

const [USER, TEAM, BERGA, BOT, TASK] = Array.from({ length: 5 }, () =>
  new ObjectId().toHexString(),
) as [string, string, string, string, string]
const SECRET = 'Balance read on the page.'
const KEY = 'berga:request:0'

useMemoryAudience({ memoryAudience: () => Promise.resolve('private') })
useIdentity({ getTeamMembership: () => Promise.resolve({ role: 'MEMBER' }) })

const row = (sessionId: string, extra: Partial<AgentConversation> = {}) => ({
  _id: new ObjectId(),
  sessionId,
  userId: USER,
  teamId: TEAM,
  title: 'Chat',
  firstMessage: '',
  messageCount: 0,
  createdAt: new Date(),
  lastActiveAt: new Date(),
  ...extra,
})
const find = async (sessionId: string) =>
  (await agentConversations().findOne({ sessionId })) as AgentConversation
const marked = async (sessionId: string) => Boolean((await find(sessionId)).mexericaChromeReadAt)
const runningOn = (sessionId: string, model: string) =>
  agentConversations().updateOne(
    { sessionId },
    { $set: { agentRuntime: 'opencode', initialSessionConfig: { model } } },
  )
const ask = async (name: string) => {
  const handlers = mergeToolHandlers(leaderTools(), {
    teamId: TEAM,
    userId: USER,
    sessionId: BERGA,
    locale: 'pt-BR',
    turnKey: 'turn',
    turnOrigin: 'user',
    bergaRole: 'leader',
  })
  const result = await handlers[name]!({})

  expect(result.isError).toBeFalsy()

  return JSON.stringify(result.structuredContent)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('BERGA and Chrome content', () => {
  beforeAll(async () => {
    registerBerga()
    await connectDb()
    await setupBergaDispatch()
  })
  beforeEach(async () => {
    const now = new Date()
    const report = { id: 'r1', status: 'done' as const, summary: SECRET, at: now }

    await agentConversations().deleteMany({ teamId: TEAM })
    await bergaRequests().deleteMany({ teamId: TEAM })
    await agentConversations().insertMany([
      row(BERGA, { title: 'BERGA', metadata: { source: 'agent.berga' } }),
      row(BOT, { title: 'Inbox', avatar: '05-rembrandt' }),
      row(TASK, {
        parentSessionId: BOT,
        delegation: { requestId: KEY } as never,
        taskReport: report,
      }),
    ])
    await bergaRequests().insertOne({
      _id: `request-${TEAM}`,
      userId: USER,
      teamId: TEAM,
      originSessionId: BERGA,
      turnKey: 'asked',
      title: 'Check',
      locale: 'pt-BR',
      status: 'done',
      createdAt: now,
      updatedAt: now,
      deadlineAt: now,
      delivery: { deliveredAt: now },
      steps: [
        {
          index: 0,
          key: KEY,
          botId: BOT,
          sessionId: TASK,
          title: 'Check',
          prompt: 'Check.',
          status: 'done',
          prepared: true,
          outcome: { kind: 'done', summary: SECRET, reportId: 'r1', at: now },
        },
      ],
    } as unknown as BergaRequestDoc)
    await markChromeRead(TASK)
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId: TEAM })
    await bergaRequests().deleteMany({ teamId: TEAM })
    await db().collection('agent_task_reports').deleteMany({ teamId: TEAM })
    await closeDb()
  })

  test('a step that read Chrome marks the chat its request answers', async () => {
    const report = {
      _id: 'r1',
      userId: USER,
      teamId: TEAM,
      sessionId: TASK,
      parentSessionId: BOT,
      status: 'done',
      summary: SECRET,
      createdAt: new Date(),
    } as unknown as TaskReport

    expect(await marked(BERGA)).toBe(false)
    expect(await deliverBergaReport(report, await find(TASK), await find(BOT))).toBe(true)
    expect(await marked(BERGA)).toBe(true)
  })

  test.each(['berga_tower', 'berga_overview'])(
    '%s leaves out what the work reported on a free model, and only that',
    async (name) => {
      await runningOn(BERGA, FREE)
      const kept = await ask(name)

      expect(kept).not.toContain(SECRET)
      expect(kept).toContain(TASK)
      expect(await marked(BERGA)).toBe(false)
      await runningOn(BERGA, PAID)
      expect(await ask(name)).toContain(SECRET)
      expect(await marked(BERGA)).toBe(true)
    },
  )

  test('a list of Tasks follows the same rule', async () => {
    const list = async () =>
      JSON.stringify(
        await createCoordinationTools(USER, BOT, TEAM).list_tasks.execute!(
          { label: 'Tasks' } as never,
          {} as never,
        ),
      )

    await runningOn(BOT, FREE)
    expect(await list()).not.toContain(SECRET)
    expect(await list()).toContain('"reported_status":"done"')
    await runningOn(BOT, PAID)
    expect(await list()).toContain(SECRET)
    expect(await marked(BOT)).toBe(true)
  })
})
