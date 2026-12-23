// MEP-1780 against a real database: "Run now" from the service to the turn, with only the runtime,
// the conversation store and identity standing in.
import '@/routes/agent'

import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { getTrigger, listTriggers, testFireTrigger } from '@/lib/agent/trigger-service'
import { closeDb, connectDb } from '@/lib/db'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { useTriggerRunExecute } from '@/lib/test/doubles/trigger-run-execute'

import type { AgentConversation } from '@/lib/agent/db'

const TEAM = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const conversation = {
  sessionId: 'task',
  userId: OWNER,
  teamId: TEAM,
  title: 'Resumo',
  firstMessage: 'Resumo',
  agentRuntime: 'claude-code',
  runtimeId: 'abcdefabcdefabcdefabcdef',
} as AgentConversation
let archivedAt: Date | undefined
const turns: string[] = []

useRedis({ redisEnabled: () => false, withRedis: async () => null })
useIdentity({
  getTeamMembership: async () => ({ role: 'MEMBER' }),
  signNuphosToken: () => 'test-token',
})
useTriggerRunExecute({
  executeAgentForTrigger: async (params) => {
    turns.push(params.messages.at(-1)!.id)

    return { status: 'completed', finishReason: 'stop' }
  },
})
const cursor = () => ({
  sort: () => cursor(),
  limit: () => cursor(),
  project: () => cursor(),
  toArray: async () => [],
})

useAgentDb({
  agentMessages: () => ({ findOne: async () => null, find: () => cursor() }),
  getConversationBySessionId: async () => ({
    ...conversation,
    ...(archivedAt ? { archivedAt } : {}),
  }),
  getConversationWithMessages: async () => ({ conversation, messages: [] }),
})

const owner = { userId: OWNER, teamId: TEAM }

async function routine(enabled: boolean) {
  const { insertedId } = await agentTriggers().insertOne({
    userId: OWNER,
    teamId: TEAM,
    name: 'Resumo',
    triggerType: 'cron',
    cronExpression: '0 9 * * 1',
    timeZone: 'UTC',
    targetSessionId: 'task',
    messageTemplate: 'Resuma a semana',
    enabled,
    configRevision: 1,
    missedRunAt: new Date('2026-12-21T09:00:00Z'),
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
  })

  return insertedId.toHexString()
}
const row = async (id: string) => (await agentTriggers().findOne({ _id: new ObjectId(id) }))!
const ran = async (id: string) => {
  for (let tries = 0; tries < 50 && !(await row(id)).lastRunAt; tries++) await Bun.sleep(50)
  await Bun.sleep(200)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Run now', () => {
  setDefaultTimeout(30_000)
  beforeAll(async () => {
    await connectDb()
  })
  beforeEach(async () => {
    turns.length = 0
    archivedAt = undefined
    await agentTriggers().deleteMany({ teamId: TEAM })
  })
  afterAll(async () => {
    await agentTriggers().deleteMany({ teamId: TEAM })
    await closeDb()
  })

  test('five requests of one press at the same time start one turn', async () => {
    const id = await routine(true)
    const answers = await Promise.all(
      Array.from({ length: 5 }, () => testFireTrigger(id, owner, undefined, 'press-0001')),
    )

    await ran(id)
    expect(turns).toHaveLength(1)
    expect(answers.filter(({ duplicate }) => !duplicate)).toHaveLength(1)
  })

  test('a paused automation runs once, stays paused and its missed run is settled', async () => {
    const id = await routine(false)

    await testFireTrigger(id, owner, undefined, 'press-0001')
    await ran(id)
    expect(turns).toHaveLength(1)
    const after = await row(id)

    expect(after.enabled).toBe(false)
    expect(after.cronExpression).toBe('0 9 * * 1')
    expect(after.configRevision).toBe(1)
    expect(after.missedRunAt).toBeUndefined()
  })

  test('an archived conversation refuses the press, which can be used again once it is back', async () => {
    const id = await routine(false)

    archivedAt = new Date()
    expect(
      await testFireTrigger(id, owner, undefined, 'press-0001').catch(
        (error: { code: string }) => error.code,
      ),
    ).toBe('trigger_target_session_archived')
    expect(turns).toEqual([])
    archivedAt = undefined
    await testFireTrigger(id, owner, undefined, 'press-0001')
    await ran(id)
    expect(turns).toHaveLength(1)
  })

  test('the server announces the button to the owner only, and never the presses', async () => {
    const id = await routine(true)

    await testFireTrigger(id, owner, undefined, 'press-0001')
    await ran(id)
    const [listed] = await listTriggers(owner)

    expect(listed).toMatchObject({ id, canRunNow: true })
    expect(listed).not.toHaveProperty('runNowRequests')
    expect(await getTrigger(id, owner)).toMatchObject({ canRunNow: true })
  })
})
