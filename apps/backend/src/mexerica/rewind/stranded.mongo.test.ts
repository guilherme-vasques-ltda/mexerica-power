// A second try after a rewind must not strand what the first one took out (MEP-1551).
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, expect, test } from 'bun:test'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { usePendingQueue } from '@/lib/test/doubles/pending-queue'
import { useRedis } from '@/lib/test/doubles/redis'

import { rewindConversation, undoRewind } from './service'
import { conversationRewinds, rewoundMessages } from './store'

import type { Rewindable } from './rules'

useRedis({ redisEnabled: () => false })
useAgentRunStore({
  getActiveAgentRunForSession: async () => null,
  reserveActiveAgentRunForSession: async () => async () => {},
})
usePendingQueue({ hasQueuedTranscriptMessage: async () => false })

const owner = randomUUID()
const sessionId = randomUUID()
const read = async () =>
  (await agentConversations().findOne({ sessionId })) as unknown as Rewindable
const stored = () => agentMessages().find({ sessionId }).sort({ index: 1 }).toArray()
const visible = async () => (await stored()).map((message) => message.messageId)

async function send(...ids: string[]) {
  const base = ((await stored()).at(-1)?.index ?? -1) + 1

  await agentMessages().insertMany(
    ids.map((messageId, i) => ({
      sessionId,
      userId: owner,
      messageId,
      index: base + i,
      role: (base + i) % 2 ? ('assistant' as const) : ('user' as const),
      parts: [{ type: 'text', text: messageId }],
      createdAt: new Date(),
      updatedAt: new Date(),
    })),
  )
}

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'a second retry does not strand the original messages',
  async () => {
    const now = new Date()

    await agentConversations().insertOne({
      sessionId,
      userId: owner,
      teamId: randomUUID(),
      title: 'Fixture',
      firstMessage: 'q1',
      messageCount: 6,
      createdAt: now,
      lastActiveAt: now,
      agentRuntime: 'claude-code',
    })
    await send('q1', 'a1', 'original-q2', 'original-a2', 'original-q3', 'original-a3')
    await rewindConversation(await read(), 'a1')
    await send('second-q', 'second-a')
    await rewindConversation(await read(), 'a1')
    await send('third-q', 'third-a')

    const seen: string[][] = []

    for (let i = 0; i < 6; i++) {
      const current = await read()

      if (!current.mexericaRewinds?.[0]) break
      await undoRewind(current, current.mexericaRewinds[0].id)
      seen.push(await visible())
    }
    expect(seen.some((ids) => ids.includes('original-a3'))).toBe(true)
  },
)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'after any mix of rewinds, new messages and undos, every message can return',
  async () => {
    // A fixed sequence, so a failure repeats.
    let seed = 7
    const pick = (below: number) => {
      seed = (seed * 48_271) % 2_147_483_647

      return seed % below
    }
    const all = new Set(await visible())

    for (const { messageId } of await rewoundMessages().find({ sessionId }).toArray())
      all.add(messageId)
    const offered = async () => {
      const ids = new Set(await visible())
      const { mexericaRewinds = [] } = await read()

      return mexericaRewinds.filter((mark) => ids.has(mark.messageId))
    }

    for (let step = 0; step < 60; step++) {
      const cuts = await offered()
      const replies = (await stored()).filter(({ role }) => role === 'assistant')
      const action = pick(3)

      if (action === 0) {
        const ids = [`q-${String(step)}`, `a-${String(step)}`]

        await send(...ids)
        ids.forEach((id) => all.add(id))
      } else if (action === 1)
        await rewindConversation(await read(), replies[pick(replies.length)]?.messageId ?? '')
      else if (cuts.length > 0) await undoRewind(await read(), cuts[pick(cuts.length)]?.id ?? '')
    }
    // Undoing the cuts offered, newest branches included, passes by every message there ever was.
    const seen = new Set(await visible())
    const tried = new Set<string>()

    for (let i = 0; i < 400 && seen.size < all.size; i++) {
      const cuts = await offered()
      const next = cuts.find(({ id }) => !tried.has(id)) ?? cuts[pick(cuts.length)]

      if (!next) break
      tried.add(next.id)
      await undoRewind(await read(), next.id)
      for (const id of await visible()) seen.add(id)
    }
    expect([...all].filter((id) => !seen.has(id))).toEqual([])
    expect(await stored()).toHaveLength((await read()).messageCount)
  },
  30_000,
)

beforeAll(async () => {
  await connectDb()
})
afterAll(async () => {
  await agentConversations().deleteMany({ sessionId })
  await agentMessages().deleteMany({ sessionId })
  await rewoundMessages().deleteMany({ sessionId })
  await conversationRewinds().deleteMany({ sessionId })
  await closeDb()
})
