// MEP-1981: the connection drops during a compaction and comes back. What the agent still writes is
// no reply. The turn, its record and the observer are the real ones: only the runtime is made up.
import '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, expect, test } from 'bun:test'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { observeAutonomousUpdates } from '@/lib/claude-code-preview/autonomous-session-observer'
import { OpenAbConnectionLostError } from '@/lib/claude-code-preview/openab-acp-errors'
import { closeDb, connectDb } from '@/lib/db'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { IDLE_COMPACTION_SOURCE } from '@/mexerica/idle-compaction/policy'
import { compactSession } from '@/mexerica/manual-compaction/service'
import { executeAgentForTrigger } from '@/routes/agent/trigger-run-execute'

import type { AgentConversation } from '@/lib/agent/db'
import type { OpenAbSessionUpdate } from '@/lib/claude-code-preview/openab-acp-client'
import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

const run = test.skipIf(!process.env.TEST_MONGODB_URI)
const owner = randomUUID()
const teamId = randomUUID()
const URL = 'wss://fixture.invalid/acp'
const sessions: string[] = []
let turnKey: string | undefined

useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: async () => ({
    runtime: 'claude-code',
    runtimeId: 'fixture',
    endpoint: { url: URL, authKey: 'k', provider: 'claude-code' },
  }),
  runClaudeCodePreviewPrompt: async (args) => {
    turnKey = args.turnKey
    await args.beforePrompt?.()
    throw new OpenAbConnectionLostError('lost', true)
  },
})

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) await connectDb()
})
afterAll(async () => {
  if (!process.env.TEST_MONGODB_URI) return
  await agentMessages().deleteMany({ sessionId: { $in: sessions } })
  await agentConversations().deleteMany({ teamId })
  await closeDb()
})

const read = async (sessionId: string) => (await agentConversations().findOne({ sessionId }))!

const said = async ({ sessionId }: AgentConversation) =>
  (await agentMessages().find({ sessionId }).toArray()).map((message) => JSON.stringify(message))

async function conversation() {
  const sessionId = randomUUID()
  const now = new Date()

  sessions.push(sessionId)
  await agentConversations().insertOne({
    sessionId,
    userId: owner,
    teamId,
    title: 'Fixture',
    firstMessage: 'hi',
    messageCount: 2,
    agentRuntime: 'claude-code',
    createdAt: now,
    lastActiveAt: now,
    claudeCodePreview: { openabSessionId: 'inner', runtimeUrl: URL },
  } as never)

  return await read(sessionId)
}

/** The session as it is once the connection is back, still on its last turn's key. */
function reconnected({ sessionId }: AgentConversation) {
  let observer: ((update: OpenAbSessionUpdate) => void) | undefined
  const session = {
    teamId,
    conversationId: sessionId,
    userId: owner,
    conversationOwnerUserId: owner,
    locale: 'en-US',
    openabSessionId: 'inner',
    turnKey,
    endpoint: { url: URL, provider: 'claude-code' },
    client: {
      cancel: () => {},
      onSessionUpdate: (_id: string, handler: typeof observer) => {
        observer = handler

        return () => {}
      },
      onSessionPermission: () => () => {},
    },
  } as unknown as TeamSession

  observeAutonomousUpdates(session)

  return async (text: string) => {
    observer?.({ kind: 'status', status: 'active' })
    observer?.({ kind: 'text', text })
    observer?.({ kind: 'status', status: 'idle' })
    await Bun.sleep(300)
  }
}

const manual = (target: AgentConversation) =>
  compactSession(target, undefined, {
    read: (id) => read(id),
    waiting: async () => false,
    active: async () => false,
    claim: async () => () => {},
    probe: async () => ({ schemaVersion: 2, state: 'idle', actions: { send: true } }) as never,
    run: executeAgentForTrigger,
    renew: async () => false,
    token: () => 'fixture',
  })

const automatic = ({ sessionId }: AgentConversation) =>
  executeAgentForTrigger({
    userId: owner,
    teamId,
    sessionId,
    nuphosToken: 'fixture',
    messages: [
      {
        id: `idle-compact:${sessionId}`,
        role: 'user',
        parts: [{ type: 'text', text: '/compact' }],
      },
    ],
    firstMessage: 'hi',
    source: IDLE_COMPACTION_SOURCE,
    origin: 'user',
    locale: 'en-US',
  }).catch(() => {})

for (const [name, compact] of [
  ['/compact', manual],
  ['the automatic compaction', automatic],
] as const)
  run(`what ${name} still writes after a lost connection is no reply`, async () => {
    const target = await conversation()

    turnKey = undefined
    const ended = await compact(target)

    if (compact === manual) expect(ended).toBe('unconfirmed')
    expect(turnKey).toBeDefined()
    const write = reconnected(target)

    await write('Compaction completed.')
    expect(await said(target)).toEqual([])
    const { claudeCodePreviewContext } = await read(target.sessionId)

    expect(claudeCodePreviewContext?.handedOffTurnKey).toBeUndefined()

    // The compaction is over: what the agent starts next is a reply again.
    await write('The build finished.')
    expect(await said(target)).toEqual([expect.stringContaining('The build finished.')])
  })
