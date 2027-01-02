// My tasks on a computer, with the AI that asks first and the one that does not: who is asked, and how
// many times. Real cards, waits and permission bridge on MongoDB; the saved tasks are a double.
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'

import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { agentConversations } from '@/lib/agent/db/shared'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { agentDevices } from '@/lib/agent/devices/store'
import { setSessionBypass } from '@/lib/agent/auto-mode/store'
import { closeDb, connectDb } from '@/lib/db'
import { OPENAB_PROVIDERS } from '@/lib/claude-code-preview/runtime-provider'
import { saveAloneSettings } from '@/mexerica/act-alone/store'
import { todoistSyncs } from '@/mexerica/todoist/store'

import type { AgentDevice } from '@/lib/agent/devices/store'
import type { LocalAgentProvider } from '@/lib/agent/devices/local-runtime/protocol'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { PreviewChatTurnArgs, PreviewRunState } from '@/routes/agent/chat-preview-run'

useFakeRuntimeRequests()

const { listPendingPreviewWaits, resolvePreviewDecision } =
  await import('@/lib/claude-code-preview/decision-waiter')
const { parseToolUpdate } = await import('@/lib/claude-code-preview/preview-agent-update')
const { createPreviewToolLog } = await import('@/routes/agent/chat-preview-run')
const { handlePreviewToolUpdate } = await import('@/routes/agent/chat-preview-tool-update')
const { turnPermissions } = await import('@/routes/agent/chat-preview-permission')
const { personalAreas } = await import('./task-consent')

const teamId = `team-${randomUUID()}`
const userId = `owner-${randomUUID()}`
const mate = { teamId, everyone: false, userIds: ['teammate'], managerIds: [] }
const CALLS = [
  ['personal_tasks_list', {}],
  ['personal_task_create', { title: 'Comprar pão' }],
  ['personal_task_update', { id: '0b7c3f8e-2d4a-4f6b-9c1e-5a7d9e3b2c10', title: 'Comprar leite' }],
] as const

type Choice = 'once' | 'always' | 'no'

beforeAll(async () => {
  await connectDb()
})
/** What the person chose about being asked before a task is created or edited. */
const choices = {
  'Always ask first': () => saveAloneSettings({ teamId, userId }, { kind: 'task', ask: true }),
  'nothing done without asking': () => saveAloneSettings({ teamId, userId }, { off: true }),
  'the sync with Todoist': () => todoistSyncs().insertOne({ teamId, userId } as never),
}

afterEach(async () => {
  await saveAloneSettings({ teamId, userId }, { kind: 'task', ask: false })
  await saveAloneSettings({ teamId, userId }, { off: false })
  await todoistSyncs().deleteMany({ teamId, userId })
})
afterAll(async () => {
  await agentConversations().deleteMany({ teamId })
  await agentDevices().deleteMany({ userId })
  await closeDb()
})

async function chat(
  provider: LocalAgentProvider,
  access: AgentDevice['access'],
  { choice = 'once' as Choice, bypass = false, owner = userId } = {},
) {
  const sessionId = randomUUID()
  const deviceId = randomUUID()
  let runtimeId = localRuntimeId({ userId: owner, deviceId, provider })
  let turnKey = randomUUID()
  const ran: string[] = []
  const cards = new Set<string>()

  await agentDevices().insertOne({
    userId,
    deviceId,
    label: 'Test computer',
    platform: 'darwin',
    allowLocalExec: false,
    listsAgents: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...(access ? { access } : {}),
  })
  await agentConversations().insertOne({
    sessionId,
    teamId,
    userId,
    title: 't',
    firstMessage: 'f',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    agentRuntime: provider,
    runtimeId,
  } as never)
  if (bypass) await setSessionBypass(sessionId, userId, true)

  /** Answers every card that shows up while `work` is going on. */
  async function answering<T>(work: Promise<T>): Promise<T> {
    const state = { done: false }
    const ended = work.finally(() => {
      state.done = true
    })
    const person = (async () => {
      while (!state.done) {
        for (const wait of await listPendingPreviewWaits(userId, sessionId)) {
          cards.add(wait.waitId)
          await resolvePreviewDecision({
            userId,
            sessionId,
            waitId: wait.waitId,
            payload:
              choice === 'no'
                ? { decision: 'rejected' }
                : {
                    decision: 'approved',
                    ...(choice === 'always' && wait.kind === 'agent-permission'
                      ? { selectedOptionId: 'always' }
                      : {}),
                  },
          })
        }
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
    })()
    const result = await ended

    await person

    return result
  }

  /** The AI asks before the call, as Claude or as Codex does. */
  async function ask(name: string, input: unknown, asCodex: boolean) {
    const log = createPreviewToolLog()
    const toolCallId = randomUUID()
    const title = `mcp__nuphos-tools__${name}`

    if (asCodex) {
      const update = parseToolUpdate(toolCallId, {
        sessionUpdate: 'tool_call',
        kind: 'execute',
        status: 'in_progress',
        title: `mcp.nuphos-tools.${name}`,
        rawInput: { server: 'nuphos-tools', tool: name, arguments: input },
      })

      if (update.kind === 'tool') handlePreviewToolUpdate(() => {}, log, update)
    }
    const run = { userId, streamId: 's', channelIds: [], trace: { route: '/agent/chat' } }
    const { outcome } = await answering(
      turnPermissions(
        {
          teamId,
          sessionId,
          userId,
          actorUserId: userId,
          run,
          humanTurn: true,
          origin: 'user',
          messages: [{ role: 'user', id: 'm' }],
          endpoint: {
            provider,
            runtimeId,
            local: {
              userId: owner,
              deviceId,
              ...(access || owner !== userId ? {} : { alone: true }),
            },
          },
        } as unknown as PreviewChatTurnArgs,
        {
          current: () => run,
          emit: () => {},
          signal: new AbortController().signal,
        } as unknown as PreviewRunState,
        [],
        turnKey,
        log,
        {
          lost: new AbortController().signal,
          asked: (call) => call,
          handleTool: () => null,
          onDecision: () => {},
        },
      )({
        sessionId: 'runtime',
        options: [
          { optionId: 'once', kind: 'allow_once', name: 'Yes' },
          { optionId: 'always', kind: 'allow_always', name: 'Always' },
          { optionId: 'no', kind: 'reject_once', name: 'No' },
        ],
        ...(asCodex
          ? { mcpApproval: true, toolCall: { toolCallId, kind: 'execute', title: 'Tool call' } }
          : {
              rootTool: true,
              toolCall: { toolCallId, kind: 'other', title, name: title, rawInput: input },
            }),
      }),
    )

    return outcome.outcome === 'selected' && outcome.optionId !== 'no'
  }

  /** The call itself, as it reaches the server. */
  async function call(name: string, input: Record<string, unknown>) {
    const ctx = {
      userId,
      conversationOwnerUserId: userId,
      teamId,
      sessionId,
      turnKey,
      turnOrigin: 'user',
      locale: 'pt-BR',
      runtimeId,
      agentRuntime: provider,
    } as PreviewToolContext
    const run = () => {
      ran.push(name)

      return Promise.resolve({ ok: true })
    }

    const module = await personalAreas(ctx, {
      turn: () => Promise.resolve(true),
      area: () => true,
      hidden: async () => [],
      run: Object.fromEntries(
        [...CALLS.map(([each]) => each), 'personal_notes_find'].map((each) => [each, run]),
      ),
    })

    return answering(Promise.resolve(module.handlers(ctx)[name]!(input)))
  }

  return {
    ask,
    call,
    cards,
    ran,
    nextTurn: () => {
      turnKey = randomUUID()
    },
    /** The conversation goes on at a teammate's computer. */
    move: () => {
      runtimeId = localRuntimeId({ userId: 'teammate', deviceId: randomUUID(), provider })
    },
  }
}

const all = CALLS.map(([name]) => name)

test.each(['hermes', 'dsh', 'custom', 'cursor', 'claude-code', 'codex'] as const)(
  '%s that does not ask first: nothing asks on the person’s own computer, each call asks once on a shared one',
  async (provider) => {
    const own = await chat(provider, undefined)
    const shared = await chat(provider, [mate])

    for (const [name, input] of CALLS) {
      await own.call(name, input)
      await shared.call(name, input)
    }
    expect([own.ran, own.cards.size]).toEqual([all, 0])
    expect([shared.ran, shared.cards.size]).toEqual([all, CALLS.length])
  },
)

test.each([
  ['claude-code', false],
  ['codex', true],
  ['hermes', false],
] as const)(
  '%s that asks first: the same yes serves, with one card per call',
  async (provider, asCodex) => {
    const shared = await chat(provider, [mate])

    for (const [name, input] of CALLS) {
      expect(await shared.ask(name, input, asCodex)).toBe(true)
      await shared.call(name, input)
    }
    expect([shared.ran, shared.cards.size]).toEqual([all, CALLS.length])
  },
)

test('a yes serves one call: the same one again, another one or the next turn asks', async () => {
  const shared = await chat('claude-code', [mate])

  await shared.ask('personal_task_create', { title: 'A' }, false)
  await shared.call('personal_task_create', { title: 'B' })
  expect(shared.cards.size).toBe(2)
  await shared.call('personal_task_create', { title: 'A' })
  expect(shared.cards.size).toBe(2)
  await shared.call('personal_task_create', { title: 'A' })
  expect(shared.cards.size).toBe(3)
  await shared.ask('personal_task_create', { title: 'C' }, false)
  shared.nextTurn()
  await shared.call('personal_task_create', { title: 'C' })
  expect(shared.cards.size).toBe(5)
})

test('two equal calls with two yeses both run, with no third card', async () => {
  const shared = await chat('claude-code', [mate])

  await shared.ask('personal_tasks_list', {}, false)
  await shared.ask('personal_tasks_list', {}, false)
  await Promise.all([
    shared.call('personal_tasks_list', {}),
    shared.call('personal_tasks_list', {}),
  ])
  expect([shared.ran.length, shared.cards.size]).toEqual([2, 2])
})

test('"always" keeps serving that tool, and only it, on that computer', async () => {
  const shared = await chat('claude-code', [mate], { choice: 'always' })

  await shared.ask('personal_tasks_list', {}, false)
  shared.nextTurn()
  await shared.call('personal_tasks_list', { query: 'pão' })
  expect(shared.cards.size).toBe(1)
  await shared.call('personal_task_create', { title: 'A' })
  expect(shared.cards.size).toBe(2)
  shared.move()
  await shared.call('personal_tasks_list', {})
  expect(shared.cards.size).toBe(3)
})

test('a no runs nothing, whoever asked', async () => {
  const shared = await chat('hermes', [mate], { choice: 'no' })

  expect((await shared.call('personal_task_create', { title: 'A' })).isError).toBe(true)
  expect(await shared.ask('personal_task_create', { title: 'A' }, false)).toBe(false)
  expect((await shared.call('personal_task_create', { title: 'A' })).isError).toBe(true)
  expect(shared.ran).toEqual([])
})

test('a computer of someone else asks; Full access and the other areas go on as before', async () => {
  const theirs = await chat('hermes', undefined, { owner: 'teammate' })
  const full = await chat('hermes', [mate], { bypass: true })
  const notes = await chat('hermes', [mate])

  await theirs.call('personal_tasks_list', {})
  await full.call('personal_task_create', { title: 'A' })
  await notes.call('personal_notes_find', {})
  expect([theirs.cards.size, full.cards.size, notes.cards.size]).toEqual([1, 0, 0])
  expect([theirs.ran.length, full.ran.length, notes.ran.length]).toEqual([1, 1, 1])
})

const WRITTEN = CALLS.slice(1)
const chosen = Object.keys(choices) as (keyof typeof choices)[]

test.each(
  OPENAB_PROVIDERS.flatMap((provider) => chosen.map((choice) => [provider, choice] as const)),
)(
  '%s on the person’s own computer, with %s: one card for each task written, none to read',
  async (provider, choice) => {
    const own = await chat(provider, undefined)

    for (const [name, input] of CALLS) await own.call(name, input)
    expect([own.ran, own.cards.size]).toEqual([all, 0])
    await choices[choice]()
    await own.call('personal_tasks_list', {})
    expect(own.cards.size).toBe(0)
    for (const [name, input] of WRITTEN) await own.call(name, input)
    expect([own.ran.length, own.cards.size]).toEqual([6, WRITTEN.length])
  },
)

test.each([
  ['claude-code', false],
  ['codex', true],
] as const)(
  '%s that asks first, with Always ask first: no second card',
  async (provider, asCodex) => {
    await choices['Always ask first']()
    for (const access of [undefined, [mate]]) {
      const c = await chat(provider, access)

      for (const [name, input] of WRITTEN) {
        expect(await c.ask(name, input, asCodex)).toBe(true)
        await c.call(name, input)
      }
      expect([c.ran.length, c.cards.size]).toEqual([2, 2])
    }
  },
)

test('Always ask first holds over Full access and over an "always" given before it', async () => {
  const full = await chat('hermes', undefined, { bypass: true })
  const shared = await chat('claude-code', [mate], { choice: 'always' })

  await full.call('personal_task_create', { title: 'A' })
  await shared.ask('personal_task_create', { title: 'A' }, false)
  await shared.call('personal_task_create', { title: 'A' })
  await shared.call('personal_task_create', { title: 'B' })
  expect([full.cards.size, shared.cards.size]).toEqual([0, 1])
  await choices['Always ask first']()
  await full.call('personal_task_create', { title: 'C' })
  await shared.call('personal_task_create', { title: 'C' })
  expect([full.cards.size, shared.cards.size]).toEqual([1, 2])
})

test('with Always ask first, a no leaves the tasks as they were', async () => {
  const own = await chat('hermes', undefined, { choice: 'no' })

  await choices['Always ask first']()
  expect((await own.call('personal_task_create', { title: 'A' })).isError).toBe(true)
  expect(own.ran).toEqual([])
})
