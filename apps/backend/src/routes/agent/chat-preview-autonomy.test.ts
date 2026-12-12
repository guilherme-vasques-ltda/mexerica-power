// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, expect, test } from 'bun:test'

import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { useDb } from '@/lib/test/doubles/db'
import { useRedis } from '@/lib/test/doubles/redis'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { readPermissions } from '@/mexerica/berga/autonomy-read'
import { appClick } from '@/mexerica/berga/autonomy-read-click'

import type { PreviewChatTurnArgs, PreviewRunState } from './chat-preview-run'
import type { AgentChatBody } from './types'
import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import type {
  OpenAbPermissionHandler,
  OpenAbPermissionOutcome,
} from '@/lib/claude-code-preview/openab-acp-session'

const memory = portabilityDb()

useDb({ db: () => memory })
useRedis({ redisEnabled: () => false, withRedis: () => Promise.resolve(null) })
useFakeRuntimeRequests()

const { ownerReadTurn } = await import('./chat-preview-permission')
const { resolvePreviewWaitFromChat } = await import('./chat-preview-resume')
const { answerPermissionRequest } = await import('@/lib/claude-code-preview/openab-acp-permission')
const { handleOpenAbPermissionRequest } =
  await import('@/lib/claude-code-preview/openab-permission-bridge')
const { decideToolApproval } = await import('@/lib/claude-code-preview/tool-approval-decide')
const { registerPreviewWait, awaitPreviewDecision, resolvePreviewDecision } =
  await import('@/lib/claude-code-preview/decision-waiter')

const owner = { teamId: 'team', userId: 'owner', sessionId: 'chat' }
const auth = { userId: 'owner', sessionId: 'login' }
const name = 'mcp__nuphos-tools__berga_overview'
const call = { toolCallId: 'call', kind: 'other', status: 'pending', title: name, name }
const once = { optionId: 'allow-once', kind: 'allow_once', name: 'Yes' }
const always = { optionId: 'allow-with-updates', kind: 'allow_always', name: 'Always' }
const selected = { outcome: { outcome: 'selected', optionId: once.optionId } } as const
const token = await mintPreviewMcpToken({
  ...owner,
  apiOrigin: 'https://test',
  humanTurn: true,
  coordinationOnly: true,
})
const mount = {
  name: 'nuphos-tools',
  type: 'http' as const,
  url: 'https://test/agent-sessions/chat/teams/team/mcp-tools?tools=hash',
  headers: [{ name: 'Authorization', value: `Bearer ${token}` }],
}
const run = {
  userId: 'owner',
  streamId: 'stream',
  channelIds: [] as string[],
  trace: { route: '/agent/chat', requestId: 'turn' },
}
const state = { current: () => run } as unknown as PreviewRunState
const args = {
  ...owner,
  run,
  signedIn: true,
  humanTurn: true,
  actorUserId: 'owner',
  origin: 'user',
  messages: [{ role: 'user', id: 'message' }],
  endpoint: { provider: 'claude-code' },
} as unknown as PreviewChatTurnArgs & { signedIn: boolean }

beforeEach(() => {
  memory.rows('agent_conversations').splice(0, Infinity, {
    ...owner,
    generalAccess: 'none',
    claudeCodePreview: { openabSessionId: 'runtime' },
    claudeCodePreviewContext: {
      activeTurnKey: 'turn',
      activeTurnOrigin: 'user',
      ownerRequestId: 'message',
    },
  })
})

type Reply = (wait: PreviewWait) => Promise<unknown>

function fixture(allowed = true) {
  const events: string[] = []
  const learned: unknown[] = []
  const turn = ownerReadTurn(args, [mount], state)
  const waits: PreviewWait[] = []

  if (!turn) throw new Error('Missing turn')
  const reads = readPermissions(turn, {
    use: ({ teamId, userId, originSessionId }, id) => {
      events.push(id)
      const matches = teamId === 'team' && userId === 'owner' && originSessionId === 'chat'

      return Promise.resolve(allowed && matches)
    },
    learn: (input, id, accepted) => {
      learned.push([input.tool, id, accepted])

      return Promise.resolve()
    },
  })

  async function ask(
    fields: Record<string, unknown> = {},
    reply?: Reply,
    mode = '',
    options = [always, once],
  ) {
    const sent: OpenAbPermissionOutcome[] = []
    const sessionId = 'runtime'
    const onPermissionRequest: OpenAbPermissionHandler = (request) =>
      handleOpenAbPermissionRequest(
        {
          userId: 'owner',
          conversationOwnerUserId: 'owner',
          conversationId: 'chat',
          request,
          reads,
          run: {
            ...run,
            ...(mode === 'headless' ? { deadlineAt: 1 } : {}),
            ...(mode === 'shared' ? { channelIds: ['channel'] } : {}),
          },
          emit: () => null,
          handleTool: () => null,
        },
        {
          getSessionBypass: () => Promise.resolve(mode === 'bypass'),
          refuseExecution: () => Promise.resolve(mode === 'refused'),
          registerWait: async (input) => {
            const wait = await registerPreviewWait(input)

            waits.push(wait)

            return wait
          },
          hasPendingMessages: () => Promise.resolve(false),
          awaitDecision: async (address) => {
            const wait = waits.at(-1)

            if (!reply || !wait) return { timedOut: true as const }
            await reply(wait)

            return awaitPreviewDecision({ ...address, timeoutMs: 0 })
          },
        },
      )

    await answerPermissionRequest({
      params: { sessionId, toolCall: { ...call, rawInput: {}, ...fields }, options },
      targets: [{ sessionId, onPermissionRequest }],
      send: (result) => sent.push(result),
    })

    return sent[0]
  }

  return { ask, events, learned, waits }
}

test('only an app turn with the internal mount can use the native Claude request', () => {
  for (const change of [
    { signedIn: false },
    { origin: 'trigger' },
    { resume: {} },
    { actorUserId: 'other' },
    { endpoint: { provider: 'codex' } },
  ]) {
    expect(ownerReadTurn({ ...args, ...change } as typeof args, [mount], state)).toBeUndefined()
  }
  expect(ownerReadTurn(args, [], state)).toBeUndefined()
  expect(ownerReadTurn(args, [mount, mount], state)).toBeUndefined()
  const foreign = { ...mount, url: mount.url.replace('test', 'other') }

  expect(ownerReadTurn(args, [foreign], state)).toBeUndefined()
})

test('uses once per invocation and never replays the same approval', async () => {
  const { ask, events, learned, waits } = fixture()

  expect(await ask()).toEqual(selected)
  expect(await ask()).not.toEqual(selected)
  for (const tool of ['berga_directory', 'list_agent_runtimes']) {
    const id = `mcp__nuphos-tools__${tool}`
    const rawInput = tool === 'list_agent_runtimes' ? { label: 'Agentes' } : {}

    expect(await ask({ toolCallId: tool, name: id, title: id, rawInput })).toEqual(selected)
  }
  const next = fixture()

  expect(await next.ask()).toEqual(selected)
  expect(new Set([...events, ...next.events]).size).toBe(4)
  expect(waits).toHaveLength(1)
  expect(learned).toEqual([])
})

test('ambiguous calls, nested tools, unattended runs and native refusals cannot spend', async () => {
  for (const fields of [
    { name: undefined },
    { name: 'Bash' },
    { name: 'mcp__nuphos-tools-other__berga_overview' },
    { name: 'mcp__nuphos-tools__nuphos_tool', rawInput: { tool: 'berga_overview', arguments: {} } },
    { kind: 'execute' },
    { rootTool: true, _meta: { claudeCode: { parentToolUseId: 'parent' } } },
    { rawInput: undefined },
    { rawInput: null },
    { rawInput: [] },
    { rawInput: { channelId: 'chat' } },
  ]) {
    const f = fixture()

    expect(await f.ask(fields)).not.toEqual(selected)
    expect(f.events).toEqual([])
  }
  for (const mode of ['headless', 'shared', 'refused', 'bypass']) {
    const f = fixture()

    await f.ask({}, undefined, mode)
    expect(f.events).toEqual([])
  }
  const f = fixture()

  await f.ask({}, undefined, '', [always])
  await f.ask({ toolCallId: 'other' }, undefined, '', [once, once])
  expect(f.events).toEqual([])
})

function chat(wait: PreviewWait, approved: unknown, extra: Partial<AgentChatBody> = {}) {
  const part = {
    type: 'tool-berga_overview',
    toolCallId: wait.ref,
    state: 'approval-responded',
    approval: { id: `openab:${wait.waitId}`, approved, source: 'openab' },
  }

  return resolvePreviewWaitFromChat({
    ...owner,
    streamId: 'next',
    appClick: appClick(auth, owner),
    body: {
      id: 'chat',
      continueAfterInterruption: true,
      resumeReason: 'approval-decision',
      messages: [{ role: 'assistant', id: 'response', parts: [part as never] }],
      ...extra,
    },
  })
}

test.each([true, false])('both paths learn an explicit %p', async (accepted) => {
  const f = fixture(false)

  await f.ask({}, () =>
    decideToolApproval({
      ...owner,
      toolCallId: 'call',
      decision: accepted ? 'allow' : 'reject',
      appClick: appClick(auth, owner),
    }),
  )
  await f.ask({ toolCallId: 'next' }, (wait) => chat(wait, accepted))
  expect(f.learned).toEqual(f.waits.map((wait) => ['berga_overview', wait.waitId, accepted]))
  expect(new Set(f.waits.map((wait) => wait.waitId)).size).toBe(2)
})

test('no learning from unsigned decisions, invalid resumes or a change of audience', async () => {
  const f = fixture(false)

  await f.ask({}, (wait) =>
    resolvePreviewDecision({ ...wait, payload: { decision: 'approved', readClick: 'forged' } }),
  )
  await f.ask({ toolCallId: 'timeout' })
  await f.ask({ toolCallId: 'superseded' }, (wait) =>
    resolvePreviewDecision({
      ...wait,
      payload: { decision: 'rejected', reason: 'superseded_by_user_message' },
    }),
  )
  await f.ask({ toolCallId: 'malformed' }, (wait) => chat(wait, 'yes'))
  await f.ask({ toolCallId: 'automatic' }, (wait) =>
    chat(wait, true, { resumeReason: 'client-tool' }),
  )
  await f.ask({ toolCallId: 'changed' }, (wait) => {
    memory.rows('agent_conversations').splice(0)

    return chat(wait, false)
  })
  expect(f.events).toHaveLength(6)
  expect(f.learned).toEqual([])
  expect(appClick({ ...auth, agentRun: true }, owner)).toBeUndefined()
  expect(appClick({ ...auth, userId: 'other' }, owner)).toBeUndefined()
  expect(appClick({ ...auth, sessionId: undefined }, owner)).toBeUndefined()
})
