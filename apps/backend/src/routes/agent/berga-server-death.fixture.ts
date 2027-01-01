// One server of berga-server-death.mongo.test.ts, in a process of its own so that it can be
// killed. The turn, its record and the check are the real ones: only the runtime and the card are
// made up. It runs as a test file because the doubles need the test runner.
import '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { test } from 'bun:test'

import { connectDb } from '@/lib/db'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { heldAgain, sentOnceDeps } from '@/mexerica/berga/sent-once'

import { executeAgentForTrigger } from './trigger-run-execute'

import type { Work } from './berga-server-death.mongo.test'

const { BANK, OWNER, TEAM } = process.env as Record<string, string>
const endpoint = {
  url: 'wss://fixture.invalid/acp',
  authKey: 'k',
  provider: 'claude-code' as const,
  backendUrl: 'http://backend.invalid',
}
const route = async () => ({ runtime: 'claude-code', runtimeId: 'fixture', endpoint })
const working = new Map<string, () => Promise<void>>()

useFakeRuntimeRequests()
useConversationChatRoute({ resolveConversationChatRuntime: route as never })
useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: route as never,
  runClaudeCodePreviewPrompt: async (args) => {
    await args.beforePrompt?.()
    args.onPromptAccepted?.()
    await working.get(args.conversationId)?.()
    args.onTextDelta('Done.')

    return { stopReason: 'end_turn' } as never
  },
})
sentOnceDeps.card = async () => {
  await fetch(`${BANK}/asked`, { method: 'POST' })

  return 'unanswered'
}

/** What the Agent does: the call as its tools make it, then the rest of its turn. */
async function act({ sessionId, tool, hang }: Work) {
  if (tool) {
    const args = { payee: 'Sol', to: 'sol@acme.test', invoice: '4512' }

    if (!(await heldAgain({ userId: OWNER!, sessionId }, tool, args)))
      await fetch(`${BANK}/paid`, { method: 'POST' })
  }
  if (!hang) return
  await fetch(`${BANK}/hanging`, { method: 'POST' })
  await new Promise(() => {})
}

test('serves until it is killed', async () => {
  await connectDb()
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    idleTimeout: 0,
    fetch: async (request) => {
      const work = (await request.json()) as Work

      if (work.sameTurn) await act(work)
      else {
        working.set(work.sessionId, () => act(work))
        await executeAgentForTrigger({
          userId: OWNER!,
          teamId: TEAM!,
          sessionId: work.sessionId,
          nuphosToken: 'fixture',
          messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'go' }] }],
          firstMessage: 'hi',
          source: 'fixture',
          origin: 'user',
          locale: 'en',
        })
      }

      return new Response('ended')
    },
  })

  await fetch(`${BANK}/up`, { method: 'POST', body: String(server.port) })
  await new Promise(() => {})
}, 2_147_483_647)
