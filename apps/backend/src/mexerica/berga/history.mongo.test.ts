// BERGA's continuity through the real turn preparation: what a fresh session on
// each provider reads after a move, built from the database.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { preparePreviewTurn } from '@/routes/agent/chat-preview-prepare'
import { createAgentRun } from '@/routes/agent/run-registry'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'
import type { UIMessage } from 'ai'

const TEAM = new ObjectId().toHexString()
const OTHER_TEAM = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const BERGA = `berga-${new ObjectId().toHexString()}`
const PLAIN = `plain-${new ObjectId().toHexString()}`

const filler = (index: number): UIMessage => ({
  id: `f${String(index)}`,
  role: index % 2 === 0 ? 'user' : 'assistant',
  parts: [{ type: 'text', text: `step ${String(index)} ${'x'.repeat(1_500)}` }],
})
const MESSAGES: UIMessage[] = [
  {
    id: 'm1',
    role: 'user',
    parts: [
      {
        type: 'text',
        text: 'Prepare the board report from the attached numbers; do not email it.',
      },
      {
        type: 'transfer-upload',
        groupId: 'b'.repeat(24),
        status: 'ready',
        files: [{ fileName: 'q3-numbers.xlsx', size: 10, status: 'ready' }],
      } as never,
    ],
  },
  {
    id: 'm2',
    role: 'assistant',
    parts: [
      {
        type: 'tool-berga_delegate',
        toolCallId: 'call-1',
        state: 'output-available',
        input: { steps: [{ botId: 'analyst', title: 'Summarize Q3', prompt: 'x' }] },
        output: {},
      } as never,
    ],
  },
  ...Array.from({ length: 30 }, (_, index) => filler(index)),
  { id: 'now', role: 'user', parts: [{ type: 'text', text: 'Where are we?' }] },
]

function conversation(sessionId: string, extra: Partial<AgentConversation>): AgentConversation {
  return {
    sessionId,
    userId: OWNER,
    teamId: TEAM,
    title: 'BERGA',
    firstMessage: '',
    messageCount: MESSAGES.length,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...extra,
  }
}

function turnArgs(
  sessionId: string,
  provider: PreviewChatTurnArgs['endpoint']['provider'],
  teamId = TEAM,
): PreviewChatTurnArgs {
  return {
    run: createAgentRun(OWNER, sessionId, `stream-${new ObjectId().toHexString()}`),
    sessionId,
    teamId,
    userId: OWNER,
    origin: 'user',
    messages: MESSAGES,
    firstMessage: 'start',
    locale: 'en-US',
    endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider },
  }
}

/** The continuity block inside a fresh-session prompt. */
const block = (text: string) =>
  text.slice(text.indexOf('BERGA continuity'), text.indexOf('Recent turns:'))

describe.skipIf(!process.env.TEST_MONGODB_URI)('BERGA continuity on a fresh session', () => {
  beforeAll(async () => {
    await connectDb()
    await agentConversations().insertMany([
      conversation(BERGA, {
        metadata: { source: 'agent.berga' },
        agentRuntime: 'claude-code',
        inputRequests: [
          {
            id: 'card-format',
            category: 'preference',
            question: 'Slides or a document?',
            askedAt: new Date(),
            status: 'open',
          },
        ],
      }),
      conversation(PLAIN, { title: 'Report' }),
    ])
  })

  afterAll(async () => {
    await agentConversations().deleteMany({ sessionId: { $in: [BERGA, PLAIN] } })
    await closeDb()
  })

  test('every provider of a Claude → Codex → Antigravity → Claude switch reads the same record', async () => {
    const before = await agentConversations().findOne({ sessionId: BERGA })
    const fresh: string[] = []

    for (const provider of ['claude-code', 'codex', 'antigravity', 'claude-code'] as const) {
      await agentConversations().updateOne(
        { sessionId: BERGA },
        { $set: { agentRuntime: provider } },
      )
      const turn = await preparePreviewTurn(turnArgs(BERGA, provider), `request-${provider}`)

      fresh.push(turn.freshSessionMessage(false))
      // A turn on a live session gets no history at all: nothing to replay.
      expect(turn.message).not.toContain('BERGA continuity')
    }
    expect(new Set(fresh.map(block)).size).toBe(1)
    const [first = ''] = fresh

    expect(first).toContain('Prepare the board report from the attached numbers; do not email it.')
    expect(first).toContain('Slides or a document? (card card-format)')
    expect(first).toContain('berga_delegate: Summarize Q3 (call call-1)')
    expect(first).toContain('q3-numbers.xlsx (message m1)')
    // The current message is the turn's own input, never restated as history.
    expect(block(first)).not.toContain('Where are we?')
    // The identity and the stored state are untouched by preparing the turns.
    const after = await agentConversations().findOne({ sessionId: BERGA })

    expect(after?.metadata).toEqual(before?.metadata)
    expect(after?.inputRequests).toEqual(before?.inputRequests)
    expect(after?.messageCount).toBe(MESSAGES.length)
    expect(after?.parentSessionId).toBeUndefined()
  })

  test('another chat, or a request naming another team, gets only the native preamble', async () => {
    const plain = await preparePreviewTurn(turnArgs(PLAIN, 'codex'), 'request-plain')

    expect(plain.freshSessionMessage(false)).not.toContain('BERGA continuity')
    const forged = await preparePreviewTurn(turnArgs(BERGA, 'codex', OTHER_TEAM), 'request-forged')

    expect(forged.freshSessionMessage(false)).not.toContain('Slides or a document?')
  })
})
