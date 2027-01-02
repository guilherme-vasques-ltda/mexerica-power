// A server that takes a chat after an outage hears what its last turn still had to say. When a new
// message runs at once, that turn's end never comes: it is over as the runtime takes the message.
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { registry, sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { runClaudeCodePreviewPrompt } from '@/lib/claude-code-preview/agent-chat-runtime'
import {
  observeAutonomousUpdates,
  setClaudeCodeAutonomousUpdateHandler,
} from '@/lib/claude-code-preview/autonomous-session-observer'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useSessionExecutionState } from '@/lib/test/doubles/session-execution-state'

import type { OpenAbSessionUpdate } from '@/lib/claude-code-preview/openab-acp-client'
import type { TeamPreviewClient, TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

const endpoint = {
  url: 'wss://runtime.invalid/acp',
  authKey: 'k',
  provider: 'claude-code' as const,
}
const noop = () => {}
const answer = Promise.withResolvers<{ stopReason: string }>()
const accepted = Promise.withResolvers<void>()
let hear: (update: OpenAbSessionUpdate) => void = noop

const client = {
  prompt: (...args: unknown[]) => {
    hear({ kind: 'status', status: 'active' })
    hear({ kind: 'text', text: 'The answer from before.' })
    ;(args[5] as () => void)()
    accepted.resolve()

    return answer.promise
  },
  cancel: noop,
  onSessionUpdate: (_id: string, handler: typeof hear) => {
    hear = handler

    return noop
  },
  onSessionPermission: () => noop,
  onClosed: () => noop,
  onRetired: () => noop,
} as unknown as TeamPreviewClient
let acquire: ReturnType<typeof spyOn>

useAgentDb({
  getConversationPreviewAttachment: async () => ({
    openabSessionId: 'session',
    runtimeUrl: endpoint.url,
  }),
  consumeConversationRetracted: async () => false,
  consumeConversationWorkLost: async () => null,
})
useDb({ db: () => ({ collection: () => ({ findOne: async () => null }) }) })
useSessionExecutionState({
  probeExecutionState: async () => ({ schemaVersion: 2, actions: { send: true } }),
})
beforeEach(() => {
  acquire = spyOn(registry, 'acquire').mockResolvedValue(client)
})
afterEach(() => {
  acquire.mockRestore()
  sessionsByConversation.delete('team:conversation')
})

test('what the last turn said is kept as its own as soon as the next one starts', async () => {
  const heard: string[] = []
  const session: TeamSession = {
    teamId: 'team',
    conversationId: 'conversation',
    userId: 'user',
    locale: 'en-US',
    openabSessionId: 'session',
    endpoint,
    client,
    mcpServers: [],
    contextDeliveredAt: Date.now(),
  }

  setClaudeCodeAutonomousUpdateHandler(({ update, handedOffTurnKey }) => {
    heard.push(`${update.kind} ${handedOffTurnKey ?? 'before'}`)
  })
  sessionsByConversation.set('team:conversation', session)
  observeAutonomousUpdates(session)
  const turn = runClaudeCodePreviewPrompt({
    teamId: 'team',
    conversationId: 'conversation',
    userId: 'user',
    locale: 'en-US',
    message: '',
    text: 'And now?',
    turnKey: 'next',
    endpoint,
    signal: new AbortController().signal,
    onTextDelta: noop,
  })

  await accepted.promise
  await Bun.sleep(10)
  const before = ['status before', 'text before', 'complete before']

  expect(heard).toEqual(before)

  hear({ kind: 'status', status: 'idle' })
  answer.resolve({ stopReason: 'end_turn' })
  await turn
  await Bun.sleep(10)
  expect(heard).toEqual(before)
})
