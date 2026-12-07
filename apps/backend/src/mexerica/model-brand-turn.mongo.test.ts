// What reaches the model on a real turn: the prepared turn and system prompt as the Claude Code
// runtime turn composes them (`chat-preview-turn.ts`), built from the database.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-system-sender'
import { buildPreviewSystemPrompt } from '@/lib/claude-code-preview/preview-prompt'
import { closeDb, connectDb } from '@/lib/db'
import { instructionsUpdate } from '@/lib/instructions/prompt'
import { preparePreviewTurn } from '@/routes/agent/chat-preview-prepare'
import { createAgentRun } from '@/routes/agent/run-registry'

import { brandInstructionsUpdate, brandPreparedTurn, brandSystemPrompt } from './model-brand'

import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'
import type { UIMessage } from 'ai'

const ORIGIN = /\bNuphos\b(?![_-])|Grok Bot alternative|Zeabur/u
const TEAM = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const SESSION = `brand-${new ObjectId().toHexString()}`
const sentAt = new Date().toISOString()
const said = (id: string, text: string, metadata: unknown): UIMessage =>
  ({ id, role: 'user', metadata, parts: [{ type: 'text', text }] }) as UIMessage

const MESSAGES = [
  said('m1', 'Your question was answered.', systemSender('nuphos:decision', 'Nuphos')),
  said('m2', 'Conferir o deploy.', systemSender('reminder:r1', 'Reminder')),
  said(
    'm3',
    'New messages in a Nuphos channel (channelId c1).',
    systemSender('channel:c1', 'Channel'),
  ),
  said('m4', 'A delegated Task reported done.', {
    version: 1,
    sender: { type: 'agent', id: 'child', displayName: 'Nuphos agent' },
    source: 'agent.thread',
    sourceSessionId: 'child',
    sentAt,
  }),
  said('m5', 'Olá.', {
    version: 1,
    source: 'slack',
    sender: { type: 'user', id: 'u', displayName: 'Ana' },
    unattested: true,
    sentAt,
  }),
  said('m6', 'Introduce yourself.', systemSender('nuphos:bot-onboarding', 'Nuphos')),
]

function turnArgs(extra: Partial<PreviewChatTurnArgs> = {}): PreviewChatTurnArgs {
  return {
    run: createAgentRun(OWNER, SESSION, `stream-${new ObjectId().toHexString()}`),
    sessionId: SESSION,
    teamId: TEAM,
    userId: OWNER,
    origin: 'user',
    messages: MESSAGES,
    firstMessage: 'start',
    locale: 'pt-BR',
    endpoint: { url: 'ws://runtime.invalid/acp', authKey: 'k', provider: 'claude-code' },
    currentUrl: `/teams/${TEAM}/clusters/c1`,
    ...extra,
  } as PreviewChatTurnArgs
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('what the model reads on a turn', () => {
  beforeAll(async () => {
    await connectDb()
    await agentConversations().insertOne({
      sessionId: SESSION,
      userId: OWNER,
      teamId: TEAM,
      title: 'Bot',
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      instructionsDigest: 'an earlier version',
    } as never)
  })

  afterAll(async () => {
    await agentConversations().deleteMany({ sessionId: SESSION })
    await closeDb()
  })

  test('the system prompt of every runtime', async () => {
    for (const provider of ['claude-code', 'codex', 'opencode'] as const) {
      const raw = await buildPreviewSystemPrompt({
        provider,
        runtimeId: null,
        userId: OWNER,
        conversationOwnerUserId: OWNER,
        teamId: TEAM,
        sessionId: SESSION,
        locale: 'pt-BR',
      } as never)

      expect(raw).toMatch(ORIGIN)
      expect({ provider, text: brandSystemPrompt(raw) }).toEqual({
        provider,
        text: expect.not.stringMatching(ORIGIN),
      })
    }
  })

  test('the turn: every wake, the page context and a fresh session', async () => {
    const raw = await preparePreviewTurn(turnArgs(), 'request-1')
    const turn = brandPreparedTurn(raw)

    expect(`${raw.message}\n${raw.freshSessionMessage(true)}`).toMatch(ORIGIN)
    for (const text of [
      turn.message,
      turn.text,
      turn.freshSessionMessage(true),
      turn.freshSessionMessage(false),
    ])
      expect(text).not.toMatch(ORIGIN)
    expect(turn.message).toContain('Current Mexerica page context')
    expect(turn.message.match(/<nuphos_message_metadata>/gu)).toHaveLength(MESSAGES.length - 1)
    expect(turn.message).toContain('"displayName":"Mexerica agent"')
    expect(turn.message).toContain('"displayName":"Mexerica"')
  })

  test('a resumed turn', async () => {
    for (const reason of ['permission-decision', 'approval-decision', 'client-tool'] as const) {
      const turn = brandPreparedTurn(
        await preparePreviewTurn(turnArgs({ resume: { reason } }), `request-${reason}`),
      )

      expect(`${turn.message}\n${turn.text}`).not.toMatch(ORIGIN)
    }
  })

  test('a standing-instructions update', async () => {
    const update = await instructionsUpdate(TEAM, OWNER, SESSION, false)

    expect(update.text).toMatch(ORIGIN)
    expect(brandInstructionsUpdate(update).text).not.toMatch(ORIGIN)
  })
})
