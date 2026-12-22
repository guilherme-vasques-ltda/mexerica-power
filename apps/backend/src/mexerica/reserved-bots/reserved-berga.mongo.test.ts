// Work handed over through Berga stops at the line around a reserved Bot: asked by Berga herself, by
// another Bot with its owner's yes, or left over from before. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { useThreadRuntime } from '@/lib/test/doubles/thread-runtime'
import { bergaDispatchDeps, dispatchBerga, setupBergaDispatch } from '@/mexerica/berga/dispatch'
import { eligibleBot } from '@/mexerica/berga/dispatch-deps'
import { startStep } from '@/mexerica/berga/dispatch-step'
import { bergaRequests } from '@/mexerica/berga/dispatch-store'
import { proposals } from '@/mexerica/berga/proposal-store'
import { answerBergaProposal, proposeBerga } from '@/mexerica/berga/proposals'
import { registerBerga } from '@/mexerica/berga/routes'
import { catalogBerga } from '@/mexerica/berga/routing'

const id = () => new ObjectId().toHexString()
const userId = id()
const teamId = id()
const BERGA = crypto.randomUUID()
const RESERVED = crypto.randomUUID()
const PLAIN = crypto.randomUUID()
const OTHER = crypto.randomUUID()
const scope = { teamId, userId }
const as = (sessionId: string) => ({ ...scope, sessionId, locale: 'pt-BR' })
const step = (botId: string) => [{ botId, title: 'Summary', prompt: 'Read and report.' }]
const handoff = (botId: string) => ({ kind: 'handoff' as const, ...step(botId)[0]! })
const real = { ...bergaDispatchDeps }
const started: string[] = []

useRedis({ redisEnabled: () => true })
useIdentity({ getTeamMembership: () => Promise.resolve({ role: 'MEMBER' }) })
useAgentRunStore({
  getActiveAgentRunForSession: () => Promise.resolve(null),
  readRunChannels: () => Promise.resolve([]),
})
useThreadRuntime({
  assertThreadRuntime: () => Promise.resolve(undefined),
  currentPick: () => ({}),
})

const row = (sessionId: string, title: string, extra: Record<string, unknown>) => ({
  sessionId,
  ...scope,
  title,
  firstMessage: '',
  messageCount: 0,
  createdAt: new Date(),
  lastActiveAt: new Date(),
  runtimeId: 'runtime-1',
  agentRuntime: 'claude-code',
  ...extra,
})
const face = { avatar: '05-rembrandt' }
const tasksUnder = (parentSessionId: string) =>
  agentConversations().countDocuments({ teamId, parentSessionId })

async function clear() {
  await agentConversations().deleteMany({ teamId })
  await bergaRequests().deleteMany({ teamId })
  await proposals().deleteMany({ teamId })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'a reserved Bot and work given through Berga',
  () => {
    beforeAll(async () => {
      registerBerga()
      await connectDb()
      await setupBergaDispatch()
    })

    afterAll(async () => {
      Object.assign(bergaDispatchDeps, real)
      await clear()
      await closeDb()
    })

    beforeEach(async () => {
      await clear()
      started.length = 0
      await agentConversations().insertMany([
        row(BERGA, 'Berga', { metadata: { source: 'agent.berga' } }),
        row(RESERVED, 'Diary', { ...face, reservedFromBots: true }),
        row(PLAIN, 'Plain', face),
        row(OTHER, 'Other', face),
      ] as never)
      Object.assign(bergaDispatchDeps, real, {
        startTurn: (data: { sessionId: string }) => {
          started.push(data.sessionId)

          return Promise.resolve()
        },
        pickRoute: () => Promise.resolve({ reason: 'Bot machine' }),
        releaseRoute: () => Promise.resolve(),
      })
    })

    test('Berga gives it no work, alone or beside a step another Bot may take', async () => {
      await expect(dispatchBerga(as(BERGA), 'alone', step(RESERVED))).rejects.toThrow('reserved')
      await expect(
        dispatchBerga(as(BERGA), 'mixed', [...step(PLAIN), ...step(RESERVED)]),
      ).rejects.toThrow('reserved')
      expect(started).toEqual([])
      expect(await tasksUnder(RESERVED)).toBe(0)
      expect(await bergaRequests().countDocuments({ teamId })).toBe(0)
    })

    test('another Bot cannot even ask its owner to forward work to it', async () => {
      await expect(proposeBerga(as(PLAIN), 'turn', handoff(RESERVED))).rejects.toThrow(
        'Choose one of your available bots.',
      )
      expect(await proposals().countDocuments({ teamId })).toBe(0)
    })

    test('a forward already waiting when the line is there is refused at the owner’s yes', async () => {
      const card = await proposeBerga(as(PLAIN), 'turn', handoff(OTHER))

      await agentConversations().updateOne(
        { sessionId: OTHER },
        { $set: { reservedFromBots: true } },
      )
      await expect(answerBergaProposal(scope, card.id, true)).rejects.toThrow(
        'Choose one of your available bots.',
      )
      expect(started).toEqual([])
      expect(await tasksUnder(OTHER)).toBe(0)
    })

    test('a step kept from before the line does not start', async () => {
      const { id: requestId } = await dispatchBerga(as(BERGA), 'later', [
        ...step(PLAIN),
        { ...step(OTHER)[0]!, dependsOn: [0] },
      ])

      expect(started).toEqual([PLAIN])
      await agentConversations().updateOne(
        { sessionId: OTHER },
        { $set: { reservedFromBots: true } },
      )
      const doc = (await bergaRequests().findOne({ _id: requestId }))!

      await startStep(doc, doc.steps[1]!)
      expect((await bergaRequests().findOne({ _id: requestId }))?.steps[1]).toMatchObject({
        status: 'failed',
        reason: expect.stringContaining('reserved'),
      })
      expect(started).toEqual([PLAIN])
      expect(await tasksUnder(OTHER)).toBe(0)
    })

    test('it gives no work to another Bot this way either: what leaves it is asked of its owner', async () => {
      await expect(eligibleBot(scope, PLAIN, RESERVED)).rejects.toThrow('reserved')
      await expect(proposeBerga(as(RESERVED), 'turn', handoff(PLAIN))).rejects.toThrow(
        'Choose one of your available bots.',
      )
    })

    test('Bots with no line between them work as before', async () => {
      await dispatchBerga(as(BERGA), 'plain', step(PLAIN))
      const card = await proposeBerga(as(PLAIN), 'turn', handoff(OTHER))

      await answerBergaProposal(scope, card.id, true)
      expect(started).toEqual([PLAIN, OTHER])
      expect([await tasksUnder(PLAIN), await tasksUnder(OTHER)]).toEqual([1, 1])
    })

    test('agents are not offered it in the catalog; its owner still sees it', async () => {
      const ids = async (forAgent?: boolean) =>
        new Set((await catalogBerga(scope, { forAgent })).map((bot) => bot.botId))

      expect(await ids(true)).toEqual(new Set([PLAIN, OTHER]))
      expect(await ids()).toEqual(new Set([PLAIN, OTHER, RESERVED]))
    })
  },
)
