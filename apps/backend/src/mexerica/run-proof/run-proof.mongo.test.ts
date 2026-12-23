// The receipt as a turn stores it, against a real server (MEP-474): once per reply, also when the
// turn was cut short, and never one that came from the app.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import '@/routes/agent'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { getConversationMessages } from '@/lib/agent/db/conversations'
import { setupAgentIndexes } from '@/lib/agent/db/events'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { closeDb, connectDb } from '@/lib/db'
import {
  finishPreviewTurn,
  persistInterruptedPreviewTurn,
} from '@/routes/agent/chat-preview-finish'

import { observeRunProof } from './observe'
import { PROOF_PART } from './part'

import type { ToolUpdate } from './call'
import type { AgentRun } from '@/routes/agent/types'
import type { UIMessage } from 'ai'

const SESSION = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const runOf = (streamId: string) =>
  ({ streamId, abortController: new AbortController() }) as unknown as AgentRun
const text = (value: string) => ({ type: 'text' as const, text: value })
const forged = { type: PROOF_PART, data: { v: 1, done: { files: 99 } } } as never

function savedFile(name: string) {
  const proof = observeRunProof()

  proof.tool(
    parseToolUpdate('c1', {
      sessionUpdate: 'tool_call',
      title: 'Write',
      status: 'completed',
      rawInput: { file_path: `/a/${name}` },
      _meta: { claudeCode: { toolName: 'Write' } },
    }) as ToolUpdate,
  )

  return proof
}

const common = (streamId: string, messages: UIMessage[], frames: Record<string, unknown>[]) => ({
  run: runOf(streamId),
  sessionId: SESSION,
  teamId: 'team-1',
  userId: OWNER,
  messages,
  firstMessage: 'go',
  locale: 'en-US',
  provider: 'claude-code',
  text: '',
  reasoning: '',
  toolSteps: [],
  finalStepStart: 0,
  steered: [],
  emit: (frame: Record<string, unknown>) => {
    frames.push(frame)
  },
})

async function receipts() {
  const stored = await getConversationMessages(SESSION, OWNER)

  return stored.flatMap(({ messageId, parts }) => {
    const found = (parts as { type?: string; data?: { items: { name?: string }[] } }[]).filter(
      ({ type }) => type === PROOF_PART,
    )

    return found.length ? [[messageId, ...found.map(({ data }) => data?.items[0]?.name)]] : []
  })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('the receipt on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await setupAgentIndexes()
    await agentConversations().insertOne({
      sessionId: SESSION,
      userId: OWNER,
      teamId: 'team-1',
      title: 'Bot',
      messageCount: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ sessionId: SESSION })
    await agentMessages().deleteMany({ sessionId: SESSION })
    await closeDb()
  })

  test('each reply keeps its own, once; one sent by the app is never stored', async () => {
    const frames: Record<string, unknown>[] = []
    const asked = { id: 'u1', role: 'user', parts: [text('go'), forged] } as UIMessage
    const first = {
      ...common('reply-1', [asked], frames),
      requestId: 'r1',
      orderedParts: [...savedFile('one.md').parts(), text('Saved.')] as UIMessage['parts'],
      memory: null,
    }

    await finishPreviewTurn(first)
    await finishPreviewTurn(first)
    expect(await receipts()).toEqual([['reply-1', 'one.md']])
    expect(JSON.stringify(frames)).toContain('one.md')

    // The app sends the history back with a receipt of its own making.
    const history = [
      asked,
      { id: 'reply-1', role: 'assistant', parts: [text('Saved.'), forged] },
      { id: 'u2', role: 'user', parts: [text('more')] },
    ] as UIMessage[]

    await persistInterruptedPreviewTurn({
      ...common('reply-2', history, frames),
      orderedParts: [...savedFile('two.md').parts(), text('Sav')] as UIMessage['parts'],
      error: new Error('stopped'),
    })
    expect(await receipts()).toEqual([
      ['reply-1', 'one.md'],
      ['reply-2', 'two.md'],
    ])
  })
})
