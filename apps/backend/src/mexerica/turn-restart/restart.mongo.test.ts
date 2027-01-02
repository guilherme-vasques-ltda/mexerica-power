// MEP-2052: the server restarts while an agent answers. The replica that comes back carries the rest.
// The turn, its record, the handoff and its adoption are the real ones: only the runtime is made up.
import '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, expect, test } from 'bun:test'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { agentRuns } from '@/lib/agent/run-admission'
import { registry, sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import {
  listPendingPreviewWaits,
  resolvePreviewDecision,
} from '@/lib/claude-code-preview/decision-waiter'
import { adoptRuntimeHandoff } from '@/lib/claude-code-preview/runtime-handoff'
import { sessionHandoff } from '@/lib/claude-code-preview/runtime-handoff-store'
import { closeDb, connectDb } from '@/lib/db'
import { RunHandoff } from '@/lib/lifecycle'
import { outsideInTurn } from '@/mexerica/act-alone/outside'
import { bergaRequests } from '@/mexerica/berga/dispatch-store'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { listInFlightAgentRuns } from '@/routes/agent/run-registry'
import { executeAgentForTrigger } from '@/routes/agent/trigger-run-execute'

import { restartedToolText } from './tool-text'

import type { OpenAbSessionUpdate } from '@/lib/claude-code-preview/openab-acp-client'
import type { TeamPreviewClient, TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

const run = test.skipIf(!process.env.TEST_MONGODB_URI)
const owner = randomUUID()
const teamId = randomUUID()
const endpoint = {
  url: 'wss://fixture.invalid/acp',
  authKey: 'k',
  provider: 'claude-code' as const,
  backendUrl: 'http://backend.invalid',
}
const sessions: string[] = []
const route = async () => ({ runtime: 'claude-code', runtimeId: 'fixture', endpoint })

type Prompt = Parameters<
  (typeof import('@/lib/claude-code-preview/agent-chat-runtime'))['runClaudeCodePreviewPrompt']
>[0]

let prompted: ((prompt: Prompt) => void) | undefined
let emit: ((update: OpenAbSessionUpdate) => void) | undefined

useFakeRuntimeRequests()
useConversationChatRoute({ resolveConversationChatRuntime: route as never })
useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: route as never,
  runClaudeCodePreviewPrompt: async (args) => {
    await args.beforePrompt?.()
    args.onPromptAccepted?.()
    prompted?.(args)

    return await new Promise<never>(() => {})
  },
})

const client = {
  loadSession: async () => ({ alive: true }),
  getSessionExecutionState: async () => ({ state: 'active' }),
  cancel: () => {},
  onSessionUpdate: (_id: string, handler: typeof emit) => {
    emit = handler

    return () => {}
  },
  onSessionPermission: () => () => {},
  onClosed: () => () => {},
  onRetired: () => () => {},
} as unknown as TeamPreviewClient

const acquire = registry.acquire.bind(registry)

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) await connectDb()
  registry.acquire = async () => client
})
afterAll(async () => {
  registry.acquire = acquire
  if (!process.env.TEST_MONGODB_URI) return
  await agentMessages().deleteMany({ sessionId: { $in: sessions } })
  await agentConversations().deleteMany({ teamId })
  await closeDb()
})

const read = async (sessionId: string) => (await agentConversations().findOne({ sessionId }))!

const said = async (sessionId: string) =>
  JSON.stringify(await agentMessages().find({ sessionId, role: 'assistant' }).toArray())

async function until(check: () => Promise<boolean> | boolean) {
  for (let i = 0; i < 200 && !(await check()); i++) await Bun.sleep(20)
  expect(await check()).toBe(true)
}

async function started() {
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
    claudeCodePreview: { openabSessionId: 'inner', runtimeUrl: endpoint.url },
  } as never)
  const prompt = new Promise<Prompt>((resolve) => {
    prompted = resolve
  })
  const ended = executeAgentForTrigger({
    userId: owner,
    teamId,
    sessionId,
    nuphosToken: 'fixture',
    messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'go' }] }],
    firstMessage: 'hi',
    source: 'fixture',
    origin: 'user',
    locale: 'pt-BR',
  })

  return { sessionId, ended, prompt: await Promise.race([prompt, ended.then(() => undefined)]) }
}

const runOf = (sessionId: string) =>
  listInFlightAgentRuns().find((entry) => entry.sessionId === sessionId)!

/** What the old replica leaves behind, taken from the session its prompt was given. */
const handoffOf = (sessionId: string, prompt: Prompt) => ({
  ...sessionHandoff({
    teamId,
    conversationId: sessionId,
    userId: owner,
    conversationOwnerUserId: owner,
    locale: 'en-US',
    turnKey: prompt.turnKey,
    turnOrigin: prompt.turnOrigin,
    endpoint,
  } as unknown as TeamSession),
  at: Date.now(),
})

async function restart(sessionId: string, ended: Promise<unknown>) {
  runOf(sessionId).abortController.abort(new RunHandoff())
  await ended
  agentRuns.clear()
  sessionsByConversation.clear()
}

async function carriesOn(sessionId: string, prompt: Prompt) {
  expect(await adoptRuntimeHandoff(handoffOf(sessionId, prompt))).toBe('adopted')
  emit?.({ kind: 'status', status: 'active' })
  emit?.({ kind: 'text', text: 'second half.' })
  emit?.({ kind: 'status', status: 'idle' })
  await until(async () => (await said(sessionId)).includes('second half.'))
  const text = await said(sessionId)

  expect(text.split('First half,')).toHaveLength(2)
  expect(text.split('second half.')).toHaveLength(2)
  await until(async () => !(await read(sessionId)).claudeCodePreviewContext?.handedOffTurnKey)
}

run('a reply cut by a restart goes on in the conversation', async () => {
  const { sessionId, ended, prompt } = await started()

  prompt!.onTextDelta('First half, ')
  prompt!.onAgentUpdate?.({
    kind: 'tool',
    toolCallId: 'cut',
    title: 'Write file',
    status: 'in_progress',
    rawInput: { path: 'a.md' },
  } as never)
  await restart(sessionId, ended)
  expect(await said(sessionId)).toContain(restartedToolText('pt-BR'))
  await carriesOn(sessionId, prompt!)
})

run('so does one that went through an approval', async () => {
  const { sessionId, ended, prompt } = await started()
  const { executionId } = runOf(sessionId)

  prompt!.onTextDelta('First half, ')
  const answer = prompt!.onPermissionRequest!({
    sessionId: 'inner',
    toolCall: { toolCallId: 'tool', title: 'bash' },
    options: [{ optionId: 'allow', name: 'Allow once', kind: 'allow_once' }],
  })

  await until(async () => (await listPendingPreviewWaits(owner, sessionId)).length > 0)
  const [wait] = await listPendingPreviewWaits(owner, sessionId)
  const streamId = randomUUID()

  await resolvePreviewDecision({
    userId: owner,
    sessionId,
    waitId: wait!.waitId,
    payload: { decision: 'approved' },
    streamId,
  })
  await answer
  await until(() => runOf(sessionId)?.streamId === streamId)
  // Its lease is all a crash leaves, so the run that took over must name the same turn.
  expect(runOf(sessionId).executionId).toBe(executionId!)
  expect((await read(sessionId)).claudeCodePreviewContext?.activeTurnKey).toBe(executionId!)
  await restart(sessionId, ended)
  await carriesOn(sessionId, prompt!)
})

/** What the sweep of the dead server's lease leaves: no origin, and whose turn it was. */
const crashOf = (sessionId: string, prompt: Prompt, extra: object = {}) => ({
  ...handoffOf(sessionId, prompt),
  turnOrigin: undefined,
  humanTurn: true,
  abandonedStreamId: randomUUID(),
  ...extra,
})

function crash() {
  agentRuns.clear()
  sessionsByConversation.clear()
}

run(
  'after a crash the rest arrives, the turn is closed and what it changes asks first',
  async () => {
    const { sessionId, prompt } = await started()
    const turnKey = prompt!.turnKey!

    await agentConversations().updateOne(
      { sessionId },
      { $set: { 'claudeCodePreviewContext.actionUndo': true } },
    )
    crash()
    expect(await outsideInTurn(teamId, turnKey)).toBe(false)
    expect(await adoptRuntimeHandoff(crashOf(sessionId, prompt!))).toBe('adopted')
    expect(await outsideInTurn(teamId, turnKey)).toBe(true)
    expect((await read(sessionId)).claudeCodePreviewContext?.activeTurnKey).toBe(turnKey)
    emit?.({ kind: 'status', status: 'active' })
    emit?.({ kind: 'text', text: 'second half.' })
    emit?.({ kind: 'status', status: 'idle' })
    await until(async () => (await said(sessionId)).includes('second half.'))
    await until(async () => !(await read(sessionId)).claudeCodePreviewContext?.activeTurnKey)
  },
)

run(
  'of a turn carried to a good end only its payments stay in doubt, of a bad one all',
  async () => {
    for (const lastOutcome of [
      { stopReason: 'end_turn' },
      { stopReason: 'cancelled' },
      undefined,
    ]) {
      const { sessionId, prompt } = await started()
      const _id = randomUUID()
      const row = { to: [], at: new Date(), line: [sessionId] }
      const minute = 60_000

      // The end of this very turn may be on record before what it sent is looked at.
      await agentConversations().updateOne(
        { sessionId },
        {
          $set: {
            mexericaLastTurn: {
              startedAt: new Date(Date.now() - minute),
              at: new Date(Date.now() + minute),
              ended: 'normal',
              models: null,
            },
          },
        },
      )
      await bergaRequests().insertOne({
        _id,
        userId: owner,
        teamId,
        status: 'running',
        steps: [
          {
            sessionId,
            sent: [
              { ...row, kind: 'pay' },
              { ...row, kind: 'send' },
            ],
          },
        ],
      } as never)
      crash()
      expect(await adoptRuntimeHandoff(crashOf(sessionId, prompt!))).toBe('adopted')
      emit?.({ kind: 'status', status: 'active' })
      emit?.({ kind: 'text', text: 'second half.' })
      emit?.({ kind: 'status', status: 'idle', runtimeSnapshot: { lastOutcome } } as never)
      await until(async () => !(await read(sessionId)).claudeCodePreviewContext?.activeTurnKey)
      await Bun.sleep(50)
      const sent = (await bergaRequests().findOneAndDelete({ _id }))!.steps[0]!.sent!

      expect(sent[0]!.cut).toBe(true)
      expect(sent[1]!.cut).toBe(lastOutcome?.stopReason === 'end_turn' ? undefined : true)
    }
  },
)

run('after a crash a teammate’s turn goes on as theirs, or not at all', async () => {
  const actorUserId = randomUUID()
  const unknown = await started()

  crash()
  expect(
    await adoptRuntimeHandoff(
      crashOf(unknown.sessionId, unknown.prompt!, { actorUserId, humanTurn: undefined }),
    ),
  ).toBe('skipped')

  const known = await started()

  crash()
  expect(await adoptRuntimeHandoff(crashOf(known.sessionId, known.prompt!, { actorUserId }))).toBe(
    'adopted',
  )
  const session = sessionsByConversation.get(`${teamId}:${known.sessionId}`)

  expect(session?.runtime?.env?.NUPHOS_SESSION_ACTOR).toBe(actorUserId)
})

run('a handoff left by an older turn is still refused', async () => {
  const { sessionId, ended, prompt } = await started()

  await restart(sessionId, ended)
  expect(
    await adoptRuntimeHandoff({ ...handoffOf(sessionId, prompt!), turnKey: randomUUID() }),
  ).toBe('skipped')
})
