// Against a real MongoDB: a plan is approved once, only the version the person read, and only by
// them. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { inPlanFirst } from './lock'
import { abandonPlan, approvePlan, askPlanAgain, isPlan, planReady, startPlanFirst } from './stages'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const sessionId = `plan-first-${teamId}`
const owned = { sessionId, teamId, userId }
const folders = { copy: '/copies/loja', source: '/Users/ana/loja', runtimeId: 'r1' }
const uri = process.env.TEST_MONGODB_URI
const read = async () => (await agentConversations().findOne({ sessionId }))!
const code = (code: string) => expect.objectContaining({ code })

test('silence, or the failure the runtime writes in its place, is no plan to approve', () => {
  for (const text of ['', '(no response)', '⚠️ The agent did not produce a response. Try again.'])
    expect(isPlan(text)).toBe(false)
  expect(isPlan('1. Read the file.')).toBe(true)
  expect(isPlan('⚠️ Careful with prices.\n\n1. Change the file.')).toBe(true)
})

describe.skipIf(!uri)('the stages of a plan', () => {
  beforeAll(async () => {
    await connectDb()
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId })
    await closeDb()
  })
  beforeEach(async () => {
    await agentConversations().deleteMany({ teamId })
    await agentConversations().insertOne({
      ...owned,
      title: 'x',
      firstMessage: 'x',
      messageCount: 1,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    } as never)
    await startPlanFirst(owned, folders)
  })

  test('starts in the copy, locked, and a resend of the same request changes nothing', async () => {
    await startPlanFirst(owned, folders)
    const found = await read()

    expect(found.workspace?.path).toBe(folders.copy)
    expect(found.mexericaPlanFirst).toEqual({
      stage: 'planning',
      version: 1,
      source: folders.source,
    })
    expect(await inPlanFirst(sessionId)).toBe(true)
  })

  test('is not approved before the plan is ready', async () => {
    await expect(approvePlan((await read()) as never, 1)).rejects.toEqual(
      code('plan_first_changed'),
    )
  })

  test('two approvals at once open it once, in the project, with a new session', async () => {
    await agentConversations().updateOne(
      { sessionId },
      { $set: { claudeCodePreview: { openabSessionId: 's', runtimeUrl: 'u' } as never } },
    )
    await planReady(sessionId)
    const conversation = (await read()) as never
    const results = await Promise.allSettled([
      approvePlan(conversation, 1),
      approvePlan(conversation, 1),
    ])

    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
    const found = await read()

    expect(found.workspace?.path).toBe(folders.source)
    expect(found.claudeCodePreview).toBeUndefined()
    expect(await inPlanFirst(sessionId)).toBe(false)
  })

  test('an approval of the plan before the change does not open the new one', async () => {
    await planReady(sessionId)
    await askPlanAgain(sessionId, false)
    await planReady(sessionId)
    await expect(approvePlan((await read()) as never, 1)).rejects.toEqual(
      code('plan_first_changed'),
    )
    await approvePlan((await read()) as never, 2)
  })

  test('an abandoned plan stays locked until the person asks for another', async () => {
    await planReady(sessionId)
    await abandonPlan(owned, 1)
    expect(await inPlanFirst(sessionId)).toBe(true)
    await expect(approvePlan((await read()) as never, 1)).rejects.toEqual(
      code('plan_first_changed'),
    )
    expect(await askPlanAgain(sessionId, false)).toBe(false)
    expect(await askPlanAgain(sessionId, true)).toBe(true)
    expect((await read()).mexericaPlanFirst).toMatchObject({ stage: 'planning', version: 2 })
  })

  test('nobody else approves it', async () => {
    await planReady(sessionId)
    const other = { ...(await read()), userId: new ObjectId().toHexString() }

    await expect(approvePlan(other as never, 1)).rejects.toEqual(code('plan_first_changed'))
  })
})
