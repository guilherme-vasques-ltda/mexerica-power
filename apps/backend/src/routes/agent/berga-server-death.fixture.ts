// One server of berga-server-death.mongo.test.ts, in a process of its own so that it can be
// killed. The turn, its record and the check are the real ones: only the runtime and the card are
// made up. It runs as a test file because the doubles need the test runner.
import '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { test } from 'bun:test'

import { agentConversations } from '@/lib/agent/db/shared'
import { connectDb } from '@/lib/db'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { withoutCompactionReplies } from '@/mexerica/auto-compaction/handed-on'
import { withLostTurns } from '@/mexerica/berga/left-turn'
import { heldAgain, sentOnceDeps } from '@/mexerica/berga/sent-once'
import { acquireConversationHandoffAdoption } from '@/mexerica/handoff-turn-fence'

import { autonomous } from './chat-preview-autonomous-runs'
import { executeAgentForTrigger } from './trigger-run-execute'

import type { Work } from './berga-server-death.mongo.test'

const endpoint = {
  url: 'wss://fixture.invalid/acp',
  authKey: 'k',
  provider: 'claude-code' as const,
  backendUrl: 'http://backend.invalid',
}
const route = async () => ({ runtime: 'claude-code', runtimeId: 'fixture', endpoint })
const working = new Map<string, () => Promise<void>>()
/** Where the outside is, as the last work said. */
let bank = ''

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
  await fetch(`${bank}/asked`, { method: 'POST' })

  return 'unanswered'
}

/** What the Agent does: the call as its tools make it, then the rest of its turn. */
async function act({ sessionId, owner, tool, hang }: Work) {
  if (tool) {
    const args = { payee: 'Sol', to: 'sol@acme.test', invoice: '4512' }

    if (!(await heldAgain({ userId: owner, sessionId }, tool, args)))
      await fetch(`${bank}/paid`, { method: 'POST' })
  }
  if (!hang) return
  await fetch(`${bank}/hanging`, { method: 'POST' })
  await new Promise(() => {})
}

const live = withLostTurns(withoutCompactionReplies(autonomous).update)

/** The Agent outlived its server: this one takes the turn, which ends as the runtime says. */
async function carry({ sessionId, owner, team, carried }: Work) {
  const chat = async () => (await agentConversations().findOne({ sessionId }))!
  const turnKey = (await chat()).claudeCodePreviewContext!.activeTurnKey!
  const adoptionId = randomUUID()
  const turn = {
    teamId: team,
    conversationId: sessionId,
    userId: owner,
    conversationOwnerUserId: owner,
    locale: 'en',
    handedOffTurnKey: turnKey,
    handoffAdoptionId: adoptionId,
  }

  await acquireConversationHandoffAdoption({
    sessionId,
    teamId: team,
    ownerUserId: owner,
    adoptionId,
    mode: 'active',
    turnKey,
  })
  await live({
    ...turn,
    update: { kind: 'text', text: 'The tool failed.', messageId: 'm' },
  } as never)
  await live({
    ...turn,
    update: { kind: 'complete', runtimeSnapshot: { lastOutcome: { stopReason: carried } } },
  } as never)
  while ((await chat()).claudeCodePreviewContext?.activeTurnKey) await Bun.sleep(10)
}

test('serves until it is killed', async () => {
  await connectDb()
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    idleTimeout: 0,
    fetch: async (request) => {
      const work = (await request.json()) as Work

      bank = work.bank

      if (work.carried) await carry(work)
      else if (work.sameTurn) await act(work)
      else {
        working.set(work.sessionId, () => act(work))
        await executeAgentForTrigger({
          userId: work.owner,
          teamId: work.team,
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

  process.send!(server.port)
  await new Promise(() => {})
}, 2_147_483_647)
