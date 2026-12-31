// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { appendMcpServerNotices } from '@/lib/mcp/declaration-budget'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useSessionExecutionState } from '@/lib/test/doubles/session-execution-state'
import { fileTouchIndex } from '@/mexerica/file-touch/index'

import { registry, sessionsByConversation } from './agent-chat-registry'
import { SESSION_CONTEXT_REFRESH_MS, runClaudeCodePreviewPrompt } from './agent-chat-runtime'

import type { PromptSessionContext } from './openab-acp-session'
import type { TeamPreviewClient } from './team-openab-runtime'

const endpoint = {
  url: 'wss://runtime.invalid/acp',
  authKey: 'transport-fixture',
  provider: 'codex' as const,
}
const attachment = { openabSessionId: 'session', runtimeUrl: endpoint.url }
const calls: string[] = []
const loadedTokens: (string | undefined)[] = []
const loadedPrompts: (string | undefined)[] = []
const promptedContexts: (PromptSessionContext | undefined)[] = []
const prompts: { text: string; lead: string }[] = []
const noop = () => {}
const client = {
  loadSession: async (
    _session: string,
    _cwd: string,
    _mcp: unknown,
    prompt: string | undefined,
    runtime: PromptSessionContext['runtime'],
  ) => {
    calls.push('load')
    loadedPrompts.push(prompt)
    loadedTokens.push(runtime?.env?.NUPHOS_TOKEN)

    return { alive: true }
  },
  prompt: async (
    _session: string,
    text: string,
    _onText: unknown,
    _onUpdate: unknown,
    _onPermission: unknown,
    onAccepted: () => void,
    context?: PromptSessionContext,
    _attachments?: unknown,
    lead = '',
  ) => {
    // The runtime admitted the turn, as it does before streaming.
    onAccepted()
    calls.push('prompt')
    promptedContexts.push(context)
    prompts.push({ text, lead })

    return { stopReason: 'end_turn' }
  },
  onSessionUpdate: () => noop,
  onSessionPermission: () => noop,
  onClosed: () => noop,
  onRetired: () => noop,
} as unknown as TeamPreviewClient
let acquire: ReturnType<typeof spyOn>

useAgentDb({
  getConversationPreviewAttachment: async () => attachment,
  consumeConversationRetracted: async () => false,
  consumeConversationWorkLost: async () => false,
})
useDb({ db: () => ({ collection: () => ({ findOne: async () => null }) }) })
useSessionExecutionState({
  probeExecutionState: async () => ({ schemaVersion: 2, actions: { send: true } }),
})

function placeSession(contextDeliveredAt: number) {
  sessionsByConversation.set('team:conversation', {
    teamId: 'team',
    conversationId: 'conversation',
    userId: 'user',
    locale: 'en-US',
    openabSessionId: 'session',
    endpoint,
    client,
    mcpServers: [],
    runtime: { provider: 'codex', env: { NUPHOS_TOKEN: 'turn-1' } },
    contextDeliveredAt,
  })
}

beforeEach(() => {
  calls.length = 0
  loadedTokens.length = 0
  loadedPrompts.length = 0
  promptedContexts.length = 0
  prompts.length = 0
  acquire = spyOn(registry, 'acquire').mockResolvedValue(client)
})
afterEach(() => {
  acquire.mockRestore()
  sessionsByConversation.delete('team:conversation')
})

const run = (
  token: string,
  systemPrompt?: string,
  publicSearchRevision?: string,
  custom: PromptSessionContext['mcpServers'] = [],
) =>
  runClaudeCodePreviewPrompt({
    ...(systemPrompt ? { systemPrompt } : {}),
    publicSearchRevision,
    teamId: 'team',
    conversationId: 'conversation',
    userId: 'user',
    locale: 'en-US',
    message: '',
    text: 'Continue',
    endpoint,
    mcpServers: [
      {
        name: 'nuphos-tools',
        type: 'http',
        url: 'http://backend/mcp-tools',
        headers: [{ name: 'Authorization', value: `Bearer ${token}` }],
      },
      ...custom,
    ],
    runtime: { provider: 'codex', env: { NUPHOS_TOKEN: token } },
    signal: new AbortController().signal,
    onTextDelta: noop,
  })

test('a warm session receives the restored MCP declaration and recovery context in its next prompt', async () => {
  placeSession(Date.now())
  const base = 'You are an Agent.'
  const calendar = {
    name: 'Calendar',
    url: 'http://backend/calendar',
    type: 'http' as const,
    headers: [],
  }
  const notice = 'The actions from Calendar are available again in this conversation.'

  await run('turn-1', appendMcpServerNotices(base, ['Calendar was unavailable.']))
  await run('turn-2', appendMcpServerNotices(base, [notice]), undefined, [calendar])
  await run('turn-3', base, undefined, [calendar])

  expect(calls).toEqual(['prompt', 'prompt', 'prompt'])
  expect(
    promptedContexts.map((context) => context?.mcpServers.some(({ name }) => name === 'Calendar')),
  ).toEqual([false, true, true])
  expect(promptedContexts[1]?.systemPrompt).toContain(notice)
  expect(promptedContexts[2]?.systemPrompt).toBe(base)
})

test('every prompt on a live session carries the turn’s fresh credentials', async () => {
  placeSession(Date.now())

  await run('turn-2')
  await run('turn-3')

  expect(calls).toEqual(['prompt', 'prompt'])
  expect(promptedContexts.map((context) => context?.runtime?.env?.NUPHOS_TOKEN)).toEqual([
    'turn-2',
    'turn-3',
  ])
  expect(promptedContexts[1]?.mcpServers[0]?.headers).toEqual([
    { name: 'Authorization', value: 'Bearer turn-3' },
  ])
})

test('an isolated public search does not touch shared file-activity state', async () => {
  placeSession(Date.now())
  const release = spyOn(fileTouchIndex, 'release')

  try {
    await run('search', undefined, 'search-revision')
    expect(promptedContexts[0]?.publicSearch?.revision).toBe('search-revision')
    expect(release).not.toHaveBeenCalled()
    await run('normal')
    expect(release).toHaveBeenCalledWith('team', 'conversation')
  } finally {
    release.mockRestore()
  }
})

test('re-resumes a session whose delivered context is stale before prompting', async () => {
  placeSession(Date.now() - SESSION_CONTEXT_REFRESH_MS - 1)

  await run('turn-2')
  await run('turn-3')

  expect(calls).toEqual(['load', 'prompt', 'prompt'])
  expect(loadedTokens).toEqual(['turn-2'])
  expect(sessionsByConversation.get('team:conversation')?.client).toBe(client)
})

// Agents keep the system prompt their session started with: a changed one never reloads a live
// session. Changed standing instructions ride the turn's message instead.
test('a changed system prompt does not reload a live session', async () => {
  placeSession(Date.now())
  const session = sessionsByConversation.get('team:conversation')

  if (session) session.systemPrompt = 'Be terse.'
  await run('turn-2', 'Be terse.')
  await run('turn-3', 'Be thorough.')
  expect(calls).toEqual(['prompt', 'prompt'])
  expect(loadedPrompts).toEqual([])
})

test('memory accompanies one prompt without changing its user text or carrying over to later turns', async () => {
  placeSession(Date.now())
  const grant = {
    userId: 'user',
    teamId: 'team',
    sessionId: 'conversation',
    typedLength: 12,
    expiresAt: Date.now() + 10_000,
  }
  const input = {
    teamId: 'team',
    conversationId: 'conversation',
    userId: 'user',
    locale: 'en-US',
    message: 'User header',
    text: 'Which tests?',
    endpoint,
    signal: new AbortController().signal,
    onTextDelta: noop,
  }

  await runClaudeCodePreviewPrompt({
    ...input,
    personalMemory: async (session) =>
      session.openabSessionId === 'session' ? 'Personal context' : undefined,
    projectMemory: async () => grant,
  })
  await runClaudeCodePreviewPrompt(input)
  expect(prompts[0]).toEqual({ text: input.text, lead: 'Personal context\n\nUser header' })
  expect(prompts[1]).toEqual({ text: input.text, lead: 'User header' })
  expect(promptedContexts.map((context) => context?.projectMemory)).toEqual([grant, undefined])
  const session = sessionsByConversation.get('team:conversation')

  expect(session).not.toHaveProperty('projectMemory')
  expect(session).not.toHaveProperty('personalMemory')
})

test('a late loss of private folder access drops both blocks before dispatch', async () => {
  placeSession(Date.now())
  const session = sessionsByConversation.get('team:conversation')

  if (session) session.runtime = { ...session.runtime, workingDirectory: '/work' }
  const order: string[] = []

  await runClaudeCodePreviewPrompt({
    teamId: 'team',
    conversationId: 'conversation',
    userId: 'user',
    locale: 'en-US',
    message: 'User header',
    text: 'Which tests?',
    endpoint,
    signal: new AbortController().signal,
    onTextDelta: noop,
    personalMemory: async () => {
      await Promise.resolve()
      order.push('personal')

      return 'Private context'
    },
    projectMemory: () => {
      order.push('check')

      return Promise.resolve(undefined)
    },
  })
  expect(order).toEqual(['personal', 'check'])
  expect(prompts[0]).toEqual({ text: 'Which tests?', lead: 'User header' })
})
