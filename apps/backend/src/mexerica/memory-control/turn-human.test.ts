// Enter the routes/agent module graph through its barrel first, as its own tests do.
import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'

import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-turn'

// Which turn a person is at, stamped beside the origin and read by the tools (MEP-716).
let written: Record<string, unknown>[] = []
let stored: Record<string, unknown> = {}

useAgentDb({
  setConversationPreviewContext: async (_sessionId, _teamId, context) => {
    written.push(context)
  },
  getConversationBySessionId: async () =>
    ({
      sessionId: 'conv-1',
      userId: 'u1',
      teamId: 'team-1',
      claudeCodePreviewContext: stored,
    }) as never,
})

const { persistPreviewTurnContext } = await import('@/routes/agent/chat-preview-prepare')
const { resolvePreviewToolContext } =
  await import('@/lib/claude-code-preview/preview-tool-context-resolve')

const turn = (humanTurn: boolean, signedIn = true) =>
  ({
    humanTurn,
    signedIn,
    sessionId: 'conv-1',
    teamId: 'team-1',
    userId: 'u1',
    origin: 'user',
    localToolsEnabled: true,
    messages: [],
    run: {},
  }) as unknown as PreviewChatTurnArgs

beforeEach(() => {
  written = []
})

test('a person’s turn is stamped as theirs; a delegated turn with the same origin is not', async () => {
  await persistPreviewTurnContext(turn(true), 'a')
  await persistPreviewTurnContext(turn(false), 'b')
  expect(written[0]).toMatchObject({ activeTurnOrigin: 'user', activeTurnHuman: true })
  expect(written[1]).toMatchObject({ activeTurnOrigin: 'user' })
  expect(written[1]).not.toHaveProperty('activeTurnHuman')
})

test('a turn marked human but not sent by the signed-in app is not stamped', async () => {
  await persistPreviewTurnContext(turn(true, false), 'c')
  expect(written[0]).not.toHaveProperty('activeTurnHuman')
})

test('a live call or an MCP send, human but with no app sign-in, is not stamped', async () => {
  await persistPreviewTurnContext(
    { ...turn(true), signedIn: undefined } as unknown as PreviewChatTurnArgs,
    'd',
  )
  expect(written[0]).not.toHaveProperty('activeTurnHuman')
})

const queuedApp = { id: 'q1', chat: { signedIn: true } }
const userMessage = (id: string) => ({ id, role: 'user', parts: [{ type: 'text', text: 'hi' }] })

test('an app send that waited in the queue keeps its proof when the queue starts it', async () => {
  await persistPreviewTurnContext(
    {
      ...turn(true, false),
      queued: queuedApp,
      messages: [userMessage('q1')],
    } as unknown as PreviewChatTurnArgs,
    'e',
  )
  expect(written[0]).toMatchObject({ activeTurnHuman: true })
})

test('a queued send without the server’s proof (MCP, a live call) is not the person’s turn', async () => {
  await persistPreviewTurnContext(
    {
      ...turn(true, false),
      queued: { id: 'q2' },
      messages: [userMessage('q2')],
    } as unknown as PreviewChatTurnArgs,
    'f',
  )
  expect(written[0]).not.toHaveProperty('activeTurnHuman')
})

test('a proven send folded with another message is not stamped for both', async () => {
  await persistPreviewTurnContext(
    {
      ...turn(true, false),
      queued: queuedApp,
      messages: [userMessage('q1'), userMessage('mcp-1')],
    } as unknown as PreviewChatTurnArgs,
    'g',
  )
  expect(written[0]).not.toHaveProperty('activeTurnHuman')
})

test('a resumed turn is stamped only with the same proof as a new one', async () => {
  await persistPreviewTurnContext(
    { ...turn(true), resume: true } as unknown as PreviewChatTurnArgs,
    'h',
  )
  await persistPreviewTurnContext(
    { ...turn(true, false), resume: true } as unknown as PreviewChatTurnArgs,
    'i',
  )
  expect(written[0]).toMatchObject({ activeTurnHuman: true })
  expect(written[1]).not.toHaveProperty('activeTurnHuman')
})

test('the tools read that stamp from the conversation', async () => {
  stored = { activeTurnKey: 'a', activeTurnOrigin: 'user', activeTurnHuman: true }
  expect(
    await resolvePreviewToolContext({ userId: 'u1', teamId: 'team-1', sessionId: 'conv-1' }),
  ).toMatchObject({ turnOrigin: 'user', turnHuman: true })
  stored = { activeTurnKey: 'b', activeTurnOrigin: 'user' }
  expect(
    await resolvePreviewToolContext({ userId: 'u1', teamId: 'team-1', sessionId: 'conv-1' }),
  ).not.toHaveProperty('turnHuman')
})
