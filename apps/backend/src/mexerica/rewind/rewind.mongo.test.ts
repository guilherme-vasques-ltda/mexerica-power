import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { attachOpenAbSession } from '@/lib/claude-code-preview/openab-session-attach'
import { previewHistoryPreamble } from '@/lib/claude-code-preview/preview-history-preamble'
import { closeDb, connectDb } from '@/lib/db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { usePendingQueue } from '@/lib/test/doubles/pending-queue'
import { useRedis } from '@/lib/test/doubles/redis'
import { messageSearchIndex } from '@/mexerica/search/store'
import { REWIND_TEAM_DATA } from '@/mexerica/team-data/rewind-data'

import { withoutRewoundMessages } from './client-tail'
import { isRewindable } from './rules'
import { rewindConversation, undoRewind } from './service'
import { conversationRewinds, rewoundMessages, setupConversationRewindIndexes } from './store'

import type { Rewindable } from './rules'
import type { UIMessage } from 'ai'

let queued = false
let running = false

useRedis({ redisEnabled: () => false })
useAgentRunStore({
  getActiveAgentRunForSession: async () =>
    running ? ({ streamId: 'run', startedAt: null } as never) : null,
  reserveActiveAgentRunForSession: async () => async () => {},
})
usePendingQueue({ hasQueuedTranscriptMessage: async () => queued })

const owner = randomUUID()
const team = randomUUID()
const RUNTIME = 'wss://runtime.test/acp'
const closed: string[] = []

const text = (index: number) => `${index % 2 ? 'reply' : 'ask'} number-${String(index)}.`

async function add(sessionId: string, from: number, to: number) {
  const messages = Array.from({ length: to - from }, (_, offset) => {
    const index = from + offset
    const at = new Date(Date.UTC(2026, 0, 1, 0, index))

    return {
      sessionId,
      userId: owner,
      messageId: randomUUID(),
      index,
      role: index % 2 ? ('assistant' as const) : ('user' as const),
      parts: [{ type: 'text', text: text(index) }],
      createdAt: at,
      updatedAt: at,
    }
  })

  await agentMessages().insertMany(messages)
  await agentConversations().updateOne({ sessionId }, { $set: { messageCount: to } })
}

async function conversation(fields: Partial<Rewindable> = {}) {
  const sessionId = randomUUID()
  const now = new Date()

  await agentConversations().insertOne({
    sessionId,
    userId: owner,
    teamId: team,
    title: 'Fixture',
    firstMessage: text(0),
    messageCount: 0,
    createdAt: now,
    lastActiveAt: now,
    agentRuntime: 'claude-code',
    ...fields,
  })
  await add(sessionId, 0, 8)

  return sessionId
}
const read = async (sessionId: string) =>
  (await agentConversations().findOne({ sessionId })) as unknown as Rewindable
const stored = (sessionId: string) =>
  agentMessages().find({ sessionId }).sort({ index: 1 }).toArray()
const texts = async (sessionId: string) =>
  (await stored(sessionId)).map((message) => (message.parts[0] as { text: string }).text)
const upTo = (count: number) => Array.from({ length: count }, (_, index) => text(index))
const idAt = async (sessionId: string, index: number) =>
  (await stored(sessionId)).find((message) => message.index === index)?.messageId ?? ''
const rewindTo = async (sessionId: string, index: number) =>
  (await rewindConversation(await read(sessionId), await idAt(sessionId, index))).at(-1)
const undo = async (sessionId: string, id = '') => undoRewind(await read(sessionId), id)
const asUi = (id: string, role: 'user' | 'assistant' = 'user') =>
  ({ id, role, parts: [{ type: 'text', text: 'x' }] }) as UIMessage

function openSession(sessionId: string) {
  sessionsByConversation.set(`${team}:${sessionId}`, {
    teamId: team,
    conversationId: sessionId,
    openabSessionId: 'sess_old',
    client: {
      closeSession: async (id: string) => {
        closed.push(id)
      },
    },
  } as never)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('rewinding a conversation (MEP-1551)', () => {
  beforeAll(async () => {
    await connectDb()
    await setupConversationRewindIndexes()
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId: team })
    await agentMessages().deleteMany({ userId: owner })
    await messageSearchIndex().deleteMany({ teamId: team })
    for (const entry of REWIND_TEAM_DATA) await entry.eraseTeam?.(team)
    await closeDb()
  })
  beforeEach(() => {
    queued = false
    running = false
    closed.length = 0
  })

  describe('what the Bot sees after a rewind', () => {
    test('the open session ends and the next prompt starts one from the kept messages alone', async () => {
      const sessionId = await conversation({
        claudeCodePreview: {
          openabSessionId: 'sess_old',
          runtimeUrl: RUNTIME,
          runtimeDefaults: { model: 'model-a' },
        } as never,
        compactionSummary: 'summary holding number-6',
        compactionMessageCount: 7,
        checkpoint: { status: 'working', summary: 'number-7 done', updatedAt: new Date() } as never,
      })

      openSession(sessionId)
      const mark = await rewindTo(sessionId, 3)
      const after = await read(sessionId)

      expect(mark?.hidden).toBe(4)
      expect(await texts(sessionId)).toEqual(upTo(4))
      expect(after).toMatchObject({ messageCount: 4, initialSessionConfig: { model: 'model-a' } })
      for (const field of [
        'claudeCodePreview',
        'claudeCodePreviewContext',
        'compactionSummary',
        'compactionMessageCount',
        'checkpoint',
      ])
        expect(after).not.toHaveProperty(field)
      expect(closed).toEqual(['sess_old'])
      expect(sessionsByConversation.has(`${team}:${sessionId}`)).toBe(false)

      const calls: string[] = []
      const client = {
        loadSession: async () => {
          calls.push('load')

          return { alive: true }
        },
        createSession: async () => {
          calls.push('create')

          return { sessionId: 'sess_new' }
        },
      }
      const attached = await attachOpenAbSession(
        client as never,
        team,
        sessionId,
        { url: RUNTIME, authKey: 'key' } as never,
        [],
        undefined,
        undefined,
      )

      expect(calls).toEqual(['create'])
      expect(attached).toMatchObject({ fresh: true, openabSessionId: 'sess_new' })
      const history = (await stored(sessionId)).map(
        ({ messageId, role, parts }) => ({ id: messageId, role, parts }) as UIMessage,
      )
      const preamble =
        previewHistoryPreamble([...history, asUi('next')], after.compactionSummary) ?? ''

      expect(preamble).toContain('number-3.')
      expect(preamble).not.toMatch(/number-[4-7]/)
    })

    test('a summary and checkpoint made before the point stay', async () => {
      const checkpoint = {
        status: 'working',
        summary: 'early',
        updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 1)),
      } as never
      const sessionId = await conversation({
        compactionSummary: 'early',
        compactionMessageCount: 2,
        checkpoint,
      })

      await rewindTo(sessionId, 5)
      expect(await read(sessionId)).toMatchObject({ compactionSummary: 'early', checkpoint })
    })

    test('the search index loses the messages and gets them back', async () => {
      const sessionId = await conversation()
      const found = () => messageSearchIndex().countDocuments({ sessionId })
      const first = await rewindTo(sessionId, 1)

      expect(await found()).toBe(0)
      await undo(sessionId, first?.id)
      expect(await found()).toBe(6)
      await rewindTo(sessionId, 5)
      expect(await found()).toBe(4)
    })
  })

  describe('undo', () => {
    test('returns every message and field exactly as it was', async () => {
      const sessionId = await conversation({
        compactionSummary: 'late',
        compactionMessageCount: 7,
      })
      const before = await stored(sessionId)
      const mark = await rewindTo(sessionId, 3)

      await undo(sessionId, mark?.id)
      expect(await stored(sessionId)).toEqual(before)
      const after = await read(sessionId)

      expect(after).toMatchObject({
        messageCount: 8,
        compactionSummary: 'late',
        compactionMessageCount: 7,
      })
      expect(after.mexericaRewinds).toEqual([])
      expect(await rewoundMessages().countDocuments({ sessionId })).toBe(0)
    })

    test('sets newer messages aside instead of losing them, and can return to them', async () => {
      const sessionId = await conversation()
      const original = await stored(sessionId)
      const mark = await rewindTo(sessionId, 1)

      await add(sessionId, 2, 4)
      const newer = await stored(sessionId)
      const [swapped] = await undo(sessionId, mark?.id)

      expect(await stored(sessionId)).toEqual(original)
      expect(swapped?.hidden).toBe(2)
      await undo(sessionId, swapped?.id)
      expect(await stored(sessionId)).toEqual(newer)
    })

    test('steps back through rewinds made one on top of the other', async () => {
      const sessionId = await conversation()
      const original = await stored(sessionId)
      const first = await rewindTo(sessionId, 5)
      const second = await rewindTo(sessionId, 1)

      expect(await undo(sessionId, second?.id)).toEqual(first ? [first] : [])
      expect(await texts(sessionId)).toEqual(upTo(6))
      expect(await undo(sessionId, first?.id)).toEqual([])
      expect(await stored(sessionId)).toEqual(original)
    })

    test('returns to any of several tries, each with its own summary', async () => {
      const sessionId = await conversation({ compactionSummary: 'late', compactionMessageCount: 7 })
      const original = await stored(sessionId)
      const first = await rewindTo(sessionId, 1)

      await add(sessionId, 2, 4)
      const second = await rewindTo(sessionId, 1)

      await add(sessionId, 2, 6)
      const third = await stored(sessionId)
      const cuts = await undo(sessionId, first?.id)

      expect(await stored(sessionId)).toEqual(original)
      expect(await read(sessionId)).toMatchObject({ compactionSummary: 'late', messageCount: 8 })
      expect(cuts.map(({ id, hidden }) => [id === second?.id, hidden])).toEqual([
        [true, 2],
        [false, 4],
      ])
      await undo(sessionId, cuts[1]?.id)
      expect(await stored(sessionId)).toEqual(third)
      expect(await read(sessionId)).not.toHaveProperty('compactionSummary')
    })

    test('a cut under a reply that is itself set aside waits for it', async () => {
      const sessionId = await conversation()
      const original = await stored(sessionId)
      const inner = await rewindTo(sessionId, 5)
      const outer = await rewindTo(sessionId, 1)

      // Another message now sits where the inner cut's reply was.
      await add(sessionId, 2, 8)
      const newer = await stored(sessionId)

      await expect(undo(sessionId, inner?.id)).rejects.toMatchObject({ code: 'rewind_changed' })
      expect(await stored(sessionId)).toEqual(newer)
      await undo(sessionId, outer?.id)
      await undo(sessionId, inner?.id)
      expect(await stored(sessionId)).toEqual(original)
    })

    test('repeating a request changes nothing more', async () => {
      const sessionId = await conversation()
      const mark = await rewindTo(sessionId, 3)

      expect(await rewindTo(sessionId, 3)).toEqual(mark)
      await undo(sessionId, mark?.id)
      expect(await undo(sessionId, mark?.id)).toEqual([])
      expect(await texts(sessionId)).toEqual(upTo(8))
    })
  })

  describe('refusals', () => {
    const refused = async (sessionId: string, code: string) => {
      await expect(rewindTo(sessionId, 3)).rejects.toMatchObject({ code })
      expect(await texts(sessionId)).toEqual(upTo(8))
    }

    test('a running reply', async () => {
      running = true
      await refused(await conversation(), 'conversation_busy')
    })
    test('a queued message', async () => {
      queued = true
      await refused(await conversation(), 'conversation_busy')
    })
    test('an open question or approval', async () => {
      await refused(
        await conversation({ inputRequests: [{ id: 'q', status: 'open' }] as never }),
        'decision_pending',
      )
      await refused(
        await conversation({ approvalCards: [{ waitId: 'w', status: 'waiting' }] as never }),
        'decision_pending',
      )
    })
    test('a move to another computer', async () => {
      const sessionId = await conversation({
        runtimeOperation: { token: 't', expiresAt: new Date(Date.now() + 60_000) },
      })

      await expect(rewindTo(sessionId, 3)).rejects.toThrow()
      expect(await texts(sessionId)).toEqual(upTo(8))
    })
    test('a message of the person, or one that is not there', async () => {
      const sessionId = await conversation()

      await expect(rewindTo(sessionId, 2)).rejects.toMatchObject({ code: 'message_not_rewindable' })
      await expect(rewindConversation(await read(sessionId), 'none')).rejects.toMatchObject({
        code: 'message_not_found',
      })
    })
    test('group chats, private topics and chats another app writes', async () => {
      const plain = await read(await conversation())

      expect(isRewindable(plain, false)).toBe(true)
      expect(isRewindable(plain, true)).toBe(false)
      expect(isRewindable({ ...plain, kind: 'channel' } as never, false)).toBe(false)
      expect(isRewindable({ ...plain, botTopicOf: 'bot' }, false)).toBe(false)
      expect(isRewindable({ ...plain, metadata: { source: 'telegram.chat' } }, false)).toBe(false)
      expect(isRewindable({ ...plain, metadata: { source: 'agent.berga' } }, false)).toBe(false)
    })
  })

  test('an outdated app cannot bring rewound messages back', async () => {
    const sessionId = await conversation()
    const [kept, gone] = [await idAt(sessionId, 3), await idAt(sessionId, 7)]

    await rewindTo(sessionId, 3)
    const current = await read(sessionId)
    const next = asUi('new')
    const sent = [asUi(kept, 'assistant'), asUi(gone, 'assistant'), next]

    expect((await withoutRewoundMessages(sent, current, false)).map(({ id }) => id)).toEqual([
      kept,
      'new',
    ])
    await expect(
      withoutRewoundMessages([asUi(gone, 'assistant')], current, false),
    ).rejects.toMatchObject({ code: 'conversation_rewound' })
    expect(await withoutRewoundMessages([asUi(gone, 'assistant')], current, true)).toEqual([])
  })

  test('deleting the team or the account erases what was set aside', async () => {
    const sessionId = await conversation()

    await rewindTo(sessionId, 3)
    for (const entry of REWIND_TEAM_DATA) await entry.eraseAccount?.(owner)
    expect(await rewoundMessages().countDocuments({ userId: owner })).toBe(0)
    expect(await conversationRewinds().countDocuments({ userId: owner })).toBe(0)
  })
})
