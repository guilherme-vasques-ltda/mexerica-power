// A card closes the live stream while it waits, so an app that opens the chat then has only the
// stored card and this route to show it from. Real turn, waits, cards and routes on MongoDB; the
// agent, its request store and the turn's saving are doubles.
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import '@/routes/agent'

import { randomBytes, randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useChatPreviewFinish } from '@/lib/test/doubles/chat-preview-finish'
import { useChatPreviewPrepare } from '@/lib/test/doubles/chat-preview-prepare'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useSessionExecutionState } from '@/lib/test/doubles/session-execution-state'

import { agent } from './router'

import type { ApprovalCard } from '@/mexerica/decision-cards/store'
import type { AgentRun } from './types'
import type { UIMessage } from 'ai'

const teamId = randomBytes(12).toString('hex')
const owner = randomBytes(12).toString('hex')
let viewer = owner
let agentRun = false
let prompt: (say: (text: string) => void) => Promise<void>

useFakeRuntimeRequests()
useIdentity({
  getTeamMembership: async () => ({ role: 'MEMBER' }) as never,
  authenticateToken: async () =>
    ({ user: { id: viewer }, sessionId: 'signed-in-app', ...(agentRun && { agentRun }) }) as never,
})
useSessionExecutionState({
  conversationExecutionState: async () => ({ schemaVersion: 2, state: 'active' }) as never,
})
useChatPreviewPrepare({
  preparePreviewTurn: () =>
    Promise.resolve({
      memory: null,
      systemPrompt: undefined,
      message: 'go',
      freshSessionMessage: () => 'go',
      carried: [],
      openPromptSuggestion: () => Promise.resolve(),
      clearActiveTurn: () => Promise.resolve(),
    }),
  carriedUserMessages: () => [],
})
useChatPreviewFinish({ finishPreviewTurn: () => Promise.resolve() })
useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: async () => ({ runtime: 'codex', endpoint: null }) as never,
  runClaudeCodePreviewPrompt: async (args) => {
    await prompt((text) => args.onTextDelta?.(text))

    return { stopReason: 'end_turn' }
  },
})

const { approvedFirst } = await import('@/lib/claude-code-preview/preview-tools/local-cua-approval')
const { previewToolModules } = await import('@/lib/claude-code-preview/preview-tools')
const { askChatCard } = await import('@/mexerica/computer-access/access-card')
const { runClaudeCodePreviewChatTurn } = await import('./chat-preview-turn')
const { agentRunKey, agentRuns, createAgentRun, registerAgentRun } = await import('./run-registry')
const app = new Hono().route('/agent', agent)

app.onError(errorHandler)
beforeAll(async () => {
  await connectDb()
})
beforeEach(() => {
  viewer = owner
  agentRun = false
})
afterAll(async () => {
  await agentConversations().deleteMany({ teamId })
  await agentDevices().deleteMany({ userId: owner })
  await closeDb()
})

async function until<T>(read: () => T | Promise<T>): Promise<NonNullable<T>> {
  const deadline = Date.now() + 8_000

  for (;;) {
    const value = await read()

    if (value) return value
    if (Date.now() > deadline) throw new Error('condition never met')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

async function request(path: string, body?: unknown) {
  const response = await app.request(`/agent/conversations/${path}teamId=${teamId}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: 'Bearer x', 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })

  return { status: response.status, body: (await response.json()) as Record<string, any> }
}

async function chat(fields: Record<string, unknown> = {}) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    teamId,
    userId: owner,
    title: 't',
    firstMessage: 'f',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    agentRuntime: 'codex',
    ...fields,
  } as never)
  const run = createAgentRun(owner, sessionId, `first-${randomUUID()}`)

  registerAgentRun(run)
  const ctx = {
    userId: owner,
    sessionId,
    conversationOwnerUserId: owner,
    teamId,
    agentRuntime: 'codex',
  } as never
  const ran: string[] = []
  const pressKey = (key: string) =>
    approvedFirst(
      {
        definitions: [{ name: 'local_cua' }],
        handlers: () => ({
          local_cua: async () => {
            ran.push(key)

            return { content: [{ type: 'text', text: 'ok' }] }
          },
        }),
      },
      ['local_cua'],
    ).handlers(ctx).local_cua!({ tool: 'mac_press_key', arguments: { pid: 42, key } })

  return {
    sessionId,
    run,
    ran,
    pressKey,
    access: () =>
      askChatCard(ctx, { toolName: 'local_cua', line: 'Can I?', deviceId: 'd1', access: 'screen' }),
    turn: () =>
      runClaudeCodePreviewChatTurn({
        run,
        sessionId,
        teamId,
        userId: owner,
        messages: [
          { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'go' }] },
        ] as UIMessage[],
        origin: 'user',
        firstMessage: 'go',
        locale: 'en-US',
        endpoint: { url: 'ws://openab-team-t1.openab-runtimes.svc:8080/acp', authKey: 'k' },
      }),
    reopen: async () => (await request(`${sessionId}?tail=30&`)).body,
    details: (id: string) => request(`${sessionId}/tool-approvals/${id}?`),
    answer: (id: string, decision: 'allow' | 'reject') =>
      request(`${sessionId}/tool-approvals/${id}?`, { decision, waitId: id }),
  }
}

const typesOf = (run: AgentRun) =>
  run.frames.map((frame) => JSON.parse(frame.slice('data: '.length)) as Record<string, unknown>)
const waitingIn = (detail: Record<string, any>) =>
  ((detail.approvalCards ?? []) as (ApprovalCard & { canAnswer: boolean })[]).filter(
    (card) => card.status === 'waiting',
  )

test('an app that opens the chat late reads what a waiting card asks, answers it and follows the reply', async () => {
  const c = await chat()

  prompt = async (say) => {
    await c.pressKey('enter')
    await new Promise((resolve) => setTimeout(resolve, 1_200))
    say('after the answer')
  }
  const turn = c.turn()

  await until(() => c.run.done)
  const opened = await c.reopen()
  const [card] = waitingIn(opened)

  // Nothing else says a card waits: no run to join, no reply, no runtime request.
  expect(opened.activeRun).toBeNull()
  expect(opened.runtimeState?.requests).toBeUndefined()
  expect(card).toMatchObject({ canAnswer: true })
  // The native details still have to be read first.
  expect((await c.answer(card!.waitId, 'allow')).body.error.code).toBe('approval_summary_required')
  expect(c.ran).toEqual([])
  viewer = randomBytes(12).toString('hex')
  expect((await c.details(card!.waitId)).status).toBe(403)
  viewer = owner
  expect((await c.answer(card!.waitId, 'allow')).status).toBe(409)
  const details = await c.details(card!.waitId)

  expect(details.body.summary).toMatchObject({ tool: 'mac_press_key', pid: 42 })
  expect(details.body.call).toMatchObject({ title: 'local_cua' })
  expect((await c.answer(card!.waitId, 'allow')).status).toBe(200)
  const next = await until(async () => (await c.reopen()).activeRun as { streamId: string } | null)

  await turn
  const frames = typesOf(agentRuns.get(agentRunKey(owner, next.streamId))!)

  expect(c.ran).toEqual(['enter'])
  expect(JSON.stringify(frames)).toContain('after the answer')
  expect(waitingIn(await c.reopen())).toEqual([])
  expect((await c.details(card!.waitId)).status).toBe(404)
  expect((await c.answer(card!.waitId, 'allow')).status).toBe(409)
}, 20_000)

test('a card asked while another waits is replayed and can be answered on its own', async () => {
  const c = await chat()
  let access: Promise<boolean> | undefined

  prompt = async () => {
    const first = c.pressKey('enter')

    await until(() => c.run.done)
    access = c.access()
    await Promise.all([first, access])
  }
  const turn = c.turn()
  const [first, second] = await until(async () => {
    const cards = waitingIn(await c.reopen())

    return cards.length === 2 ? cards : null
  })

  expect(typesOf(c.run).some((frame) => frame.toolCallId === second!.waitId)).toBe(false)

  await c.details(first!.waitId)
  expect((await c.answer(first!.waitId, 'reject')).status).toBe(200)
  // The continuation can close again for the second card before the app looks for a live stream.
  const replay = await until(() =>
    [...agentRuns.values()].find(
      (run) =>
        run !== c.run &&
        run.sessionId === c.sessionId &&
        typesOf(run).some(
          (frame) => frame.type === 'tool-approval-request' && frame.toolCallId === second!.waitId,
        ),
    ),
  )
  const frames = typesOf(replay)

  expect(frames).toContainEqual(
    expect.objectContaining({ type: 'tool-input-available', toolCallId: second!.waitId }),
  )
  expect(
    frames
      .filter((frame) => frame.type === 'tool-approval-request')
      .map((frame) => frame.toolCallId),
  ).toEqual([second!.waitId])
  await until(async () => waitingIn(await c.reopen()).length === 1)
  expect(waitingIn(await c.reopen()).map((card) => card.waitId)).toEqual([second!.waitId])
  // An agent signed in as the person is told no more than before.
  agentRun = true
  expect((await c.details(second!.waitId)).status).toBe(404)
  agentRun = false
  expect((await c.details(second!.waitId)).body).toEqual({ call: { title: 'Can I?' } })
  // Two apps answer at once: one wins, and the other is told.
  const both = await Promise.all([
    c.answer(second!.waitId, 'allow'),
    c.answer(second!.waitId, 'reject'),
  ])

  expect(both.map((answer) => answer.status).sort((a, b) => a - b)).toEqual([200, 409])
  await turn
  expect(await access).toBe(both[0].status === 200)
  expect(c.ran).toEqual([])
}, 20_000)

test('the person’s tasks wait for one yes on a computer a teammate uses, and then are read', async () => {
  const before = { tasks: config.mexericaPersonalTasks, secret: config.auth.jwtSecret }
  const deviceId = randomUUID()
  const turnKey = randomUUID()
  const runtimeId = localRuntimeId({ userId: owner, deviceId, provider: 'hermes' })
  const now = new Date()

  await agentDevices().insertOne({
    userId: owner,
    deviceId,
    label: 'Test computer',
    platform: 'darwin',
    allowLocalExec: false,
    listsAgents: true,
    access: [{ teamId, everyone: false, userIds: ['teammate'], managerIds: [] }],
    createdAt: now,
    updatedAt: now,
  })
  config.mexericaPersonalTasks = { ...before.tasks, enabled: true, pilot: new Set() }
  config.auth.jwtSecret ||= 'fixture-secret'
  try {
    const c = await chat({
      agentRuntime: 'hermes',
      runtimeId,
      generalAccess: 'none',
      claudeCodePreviewContext: { activeTurnKey: turnKey, activeTurnOrigin: 'user' },
    })
    let result: unknown

    Object.assign(c.run, { actorUserId: owner })
    prompt = async () => {
      const ctx = {
        userId: owner,
        conversationOwnerUserId: owner,
        teamId,
        sessionId: c.sessionId,
        turnKey,
        turnOrigin: 'user',
        turnHuman: true,
        locale: 'pt-BR',
        agentRuntime: 'hermes',
        runtimeId,
      } as const
      const modules = await previewToolModules(ctx)
      const list = modules
        .map((module) => module.handlers(ctx).personal_tasks_list)
        .find((tool) => tool !== undefined)

      result = await list!({})
    }
    const turn = c.turn()
    const [card] = await until(async () => {
      const cards = waitingIn(await c.reopen())

      return cards.length > 0 ? cards : null
    })

    expect(result).toBeUndefined()
    await c.details(card!.waitId)
    expect((await c.answer(card!.waitId, 'allow')).status).toBe(200)
    await turn
    expect(result).toMatchObject({ structuredContent: { tasks: [] } })
    expect((await c.reopen()).approvalCards).toHaveLength(1)
  } finally {
    config.mexericaPersonalTasks = before.tasks
    config.auth.jwtSecret = before.secret
  }
}, 20_000)
