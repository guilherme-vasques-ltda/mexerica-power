import { afterAll, beforeAll, expect, test } from 'bun:test'
import { randomBytes, randomUUID } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'

import type { AskedAgain } from './resumed-wait'

const rt = useFakeRuntimeRequests()
const { awaitPreviewDecision, registerPreviewWait, resolvePreviewDecision } =
  await import('@/lib/claude-code-preview/decision-waiter')
const { resumedApprovalWait } = await import('./resumed-wait')

const mongo = test.skipIf(!process.env.TEST_MONGODB_URI)
const teamId = randomBytes(12).toString('hex')
const userId = randomBytes(12).toString('hex')

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) await connectDb()
})

afterAll(async () => {
  if (!process.env.TEST_MONGODB_URI) return
  await agentConversations().deleteMany({ teamId })
  await closeDb()
})

/** A card the server that went away left open. */
async function leftOpen(timeoutMs = 45_000) {
  const now = new Date()
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    teamId,
    userId,
    title: 'Resumed card',
    firstMessage: 'Fixture',
    messageCount: 0,
    createdAt: now,
    lastActiveAt: now,
  })
  const asked = {
    userId,
    sessionId,
    ref: randomUUID(),
    toolCall: { title: 'Bash', input: { command: 'rm -rf build' } },
    approvalCard: { toolName: 'bash', chatClosable: true },
  } satisfies AskedAgain
  const wait = await registerPreviewWait({ ...asked, kind: 'agent-permission', timeoutMs })

  return { asked, wait }
}

const cardStatus = async ({ sessionId }: AskedAgain) =>
  (await agentConversations().findOne({ sessionId }))?.approvalCards?.map(({ status }) => status)

mongo('the next server carries on the same card, and one click answers it', async () => {
  const { asked, wait } = await leftOpen()

  expect((await resumedApprovalWait(asked))?.waitId).toBe(wait.waitId)
  expect(await cardStatus(asked)).toEqual(['waiting'])
  expect(await resolvePreviewDecision({ ...wait, payload: { decision: 'approved' } })).toBe(true)
  expect(await awaitPreviewDecision(wait)).toMatchObject({
    decision: { payload: { decision: 'approved' } },
  })
  expect(await cardStatus(asked)).toEqual(['finished'])
  expect(rt.records.size).toBe(0)
})

mongo('a click given between the two servers is delivered once', async () => {
  const { asked, wait } = await leftOpen()

  await resolvePreviewDecision({ ...wait, payload: { decision: 'approved' } })
  expect((await resumedApprovalWait(asked))?.waitId).toBe(wait.waitId)
  expect(await awaitPreviewDecision(wait)).toMatchObject({
    decision: { payload: { decision: 'approved' } },
  })
  expect(await resumedApprovalWait(asked)).toBeNull()
})

mongo('one answer never goes to two requests', async () => {
  const { asked, wait } = await leftOpen()
  const both = await Promise.all([resumedApprovalWait(asked), resumedApprovalWait(asked)])

  expect(both.filter(Boolean)).toHaveLength(1)
  expect(await cardStatus(asked)).toEqual(['waiting'])
  await resolvePreviewDecision({ ...wait, payload: { decision: 'rejected' } })
  await awaitPreviewDecision(wait)
})

mongo.each<[string, Partial<AskedAgain>]>([
  ['another command', { toolCall: { title: 'Bash', input: { command: 'rm -rf /' } } }],
  [
    'a risk the card does not show',
    {
      toolCall: { title: 'Bash', input: { command: 'rm -rf build' }, risk: 'destructive' as never },
    },
  ],
  ['another tool', { approvalCard: { toolName: 'OpenAB tool', chatClosable: false } }],
  ['a call that does not say what it was given', { toolCall: { title: 'Bash' } }],
])('an approval is not reused for %s under the same id', async (_case, change) => {
  const { asked, wait } = await leftOpen()

  await resolvePreviewDecision({ ...wait, payload: { decision: 'approved' } })
  expect(await resumedApprovalWait({ ...asked, ...change })).toBeNull()
  expect(await cardStatus(asked)).toEqual(['finished'])
  expect(rt.records.size).toBe(0)
})

mongo('a call cut to fit the card is asked again', async () => {
  const { asked } = await leftOpen()
  const cut = { title: 'Bash', input: 'x'.repeat(8001) }

  for (const { wait } of rt.records.values()) wait.toolCall = cut
  expect(await resumedApprovalWait({ ...asked, toolCall: cut })).toBeNull()
})

mongo.each([[{ title: 'OpenAB tool request' }], [{ title: 'OpenAB tool request', input: {} }]])(
  'a card that never said what the call was given is asked again: %j',
  async (bare) => {
    const { asked } = await leftOpen()

    for (const { wait } of rt.records.values()) wait.toolCall = bare
    expect(await resumedApprovalWait({ ...asked, toolCall: bare })).toBeNull()
    expect(await cardStatus(asked)).toEqual(['finished'])
  },
)

mongo('a card past its time is closed, so the runtime is not kept busy', async () => {
  const { asked } = await leftOpen(0)

  expect(await resumedApprovalWait(asked)).toBeNull()
  expect(await cardStatus(asked)).toEqual(['finished'])
  expect(rt.records.size).toBe(0)
})

mongo('a card the old server closed without telling the runtime is let go of', async () => {
  const { asked } = await leftOpen()

  await agentConversations().updateOne(
    { sessionId: asked.sessionId },
    { $set: { 'approvalCards.0.status': 'finished' } },
  )
  expect(await resumedApprovalWait(asked)).toBeNull()
  expect(rt.records.size).toBe(0)
})
