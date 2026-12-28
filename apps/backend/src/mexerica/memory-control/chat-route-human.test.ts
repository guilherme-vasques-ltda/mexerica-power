// A turn is the person's own only when the signed-in app sent it (MEP-716):
// `POST /agent/chat` from an agent token, a task's run or a CLI token is not,
// so the memory guard never takes it for the person.
import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { options } from '@/lib/test/credential-options-fixture'
import { useDb } from '@/lib/test/doubles/db'
import { useAgentTranscript } from '@/lib/test/doubles/agent-transcript'
import { useAuthMiddleware } from '@/lib/test/doubles/auth-middleware'
import { useAutoModeStore } from '@/lib/test/doubles/auto-mode-store'
import { useChatConversation } from '@/lib/test/doubles/chat-conversation'
import { useChatPreviewResume } from '@/lib/test/doubles/chat-preview-resume'
import { useChatPreviewTurn } from '@/lib/test/doubles/chat-preview-turn'
import { useChatSlackBound } from '@/lib/test/doubles/chat-slack-bound'
import { useChatValidate } from '@/lib/test/doubles/chat-validate'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useCredentialOptions } from '@/lib/test/doubles/credential-options'
import { useSessionQueueSignIn } from '@/lib/test/doubles/session-queue-sign-in'
import { useSessionQueueTurn } from '@/lib/test/doubles/session-queue-turn'
import { useTeamScope } from '@/lib/test/doubles/team-scope'

const USER = '64b5f1c2e4b0a1d2c3e4f5a6'
// What the auth middleware sets besides the user: how the request was signed in.
let caller: Record<string, unknown>
// What each turn was started with.
let turns: { signedIn?: boolean; humanTurn?: boolean }[]

useDb({
  db: () => ({ collection: () => ({ findOne: async () => null, updateOne: async () => {} }) }),
})
useAuthMiddleware({
  requireAuth: async (c: { set: (k: string, v: unknown) => void }, next: () => Promise<void>) => {
    c.set('userId', USER)
    for (const [key, value] of Object.entries(caller)) c.set(key, value)
    await next()
  },
})
useAutoModeStore({ initializeSessionBypass: async () => {} })
useTeamScope({ resolveVerifiedTeamId: () => Promise.resolve('team-1') })
useChatConversation({ resolveChatConversation: () => Promise.resolve(null) })
useChatValidate({
  validateChatBody: () => {},
  acceptClientTail: (body) => Promise.resolve(body.messages),
})
useSessionQueueSignIn({ queueForSignIn: () => Promise.resolve(null) })
useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: () =>
    Promise.resolve({ runtime: 'claude-code', endpoint: { url: 'ws://runtime', authKey: 'k' } }),
})
useChatPreviewResume({ resolvePreviewWaitFromChat: () => Promise.resolve(null) })
useSessionQueueTurn({
  admitQueueableChat: () => Promise.resolve({ mode: 'run', release: () => {}, item: undefined }),
})
useChatSlackBound({
  findSlackBoundThread: () => Promise.resolve(null),
  buildSlackBoundTurnPlan: () => Promise.resolve(null),
})
useChatPreviewTurn({
  runClaudeCodePreviewChatTurn: (args) => {
    turns.push(args as never)

    return Promise.resolve()
  },
})
useAgentTranscript({ persistAcceptedConversationTurn: async () => ({ isNew: true }) })
useCredentialOptions({ getAgentCredentialOptions: () => Promise.resolve(options) })

await import('@/routes/agent/routes-chat-post')
const { agent } = await import('@/routes/agent/router')

const app = new Hono().route('/agent', agent).onError(errorHandler)

async function send(id: string) {
  const response = await app.request('/agent/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id,
      streamId: `stream-${id}`,
      teamId: 'team-1',
      messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hi' }] }],
    }),
  })

  expect(response.status).toBe(200)
  void response.body?.cancel().catch(() => {})
  const started = () => turns.length > 0

  for (let attempt = 0; attempt < 100 && !started(); attempt++) await Bun.sleep(2)
}

beforeEach(() => {
  caller = {}
  turns = []
})

test('the signed-in app’s send is the person’s own turn', async () => {
  caller = { sessionId: 'sign-in' }
  await send('conv-app')
  expect(turns[0]).toMatchObject({ signedIn: true })
})

test.each([
  ['a task run', { sessionId: 'sign-in', agentRun: true }],
  ['an agent token', { sessionId: 'sign-in', cliToken: { kind: 'agent' } }],
  ['a personal CLI token', { cliToken: { kind: 'personal' } }],
  ['a Bot token', { cliToken: { kind: 'personal', botSessionId: 'bot' } }],
])('%s posting to the chat is not the person’s own turn', async (_label, who) => {
  caller = who
  await send(`conv-${_label.replaceAll(' ', '-')}`)
  expect(turns[0]?.signedIn).not.toBe(true)
})
