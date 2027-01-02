// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import '@/routes/agent'

import { expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentTranscript } from '@/lib/test/doubles/agent-transcript'
import { useChatPreviewFinish } from '@/lib/test/doubles/chat-preview-finish'
import { useChatPreviewPrepare } from '@/lib/test/doubles/chat-preview-prepare'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useDb } from '@/lib/test/doubles/db'
import { connect, promptId, update } from '@/mexerica/turn-guards/scripted-runtime'

import type { UIMessage } from 'ai'

type Script = (send: (body: Record<string, unknown>) => void) => void | Promise<void>

const userId = 'user-plan'
const teamId = 'team-plan'
const sessionId = 'conv-plan'
const endpoint = { url: 'wss://runtime.invalid/acp', authKey: 'fixture-key' }
const messages: UIMessage[] = [
  { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Check the records' }] },
]
const done = () => Promise.resolve()
let script: Script
let finished: Record<string, unknown>[] = []
let turns = 0

useDb({
  db: () => ({
    collection: () => ({
      updateOne: done,
      findOne: () => Promise.resolve(null),
      find: () => ({ toArray: () => Promise.resolve([]) }),
    }),
  }),
})
useAgentDb({ getConversationBySessionId: () => Promise.resolve(null) })
useAgentTranscript({ persistAcceptedConversationTurn: () => Promise.resolve({ isNew: false }) })
useChatPreviewPrepare({
  preparePreviewTurn: () =>
    Promise.resolve({
      memory: null,
      systemPrompt: undefined,
      message: 'Organize the release',
      freshSessionMessage: () => 'Organize the release',
      carried: [],
      openPromptSuggestion: done,
      clearActiveTurn: done,
    }),
})
useChatPreviewFinish({
  finishPreviewTurn: (args) => {
    finished = [...(args.orderedParts as Record<string, unknown>[])]
    args.onRuntimeComplete?.()

    return Promise.resolve()
  },
})
useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: () => Promise.resolve({ runtime: 'claude-code', endpoint }),
  runClaudeCodePreviewPrompt: async (args) => {
    const { client, socket } = await connect({
      promptTimeoutMs: 2000,
      promptProgressTimeoutMs: 2000,
    })
    const prompting = client.prompt(sessionId, args.message, args.onTextDelta, args.onAgentUpdate)

    try {
      const id = await promptId(socket)

      await script((body) => socket.receive(update(sessionId, body)))
      socket.receive({ jsonrpc: '2.0', id, result: { stopReason: 'end_turn' } })

      return await prompting
    } finally {
      client.close()
    }
  },
})

const { runClaudeCodePreviewChatTurn } = await import('./chat-preview-turn')
const { createAgentRun } = await import('./run-registry')

async function turn(updates: Script) {
  script = updates
  const run = createAgentRun(userId, sessionId, `stream-plan-${String(++turns)}`)

  await runClaudeCodePreviewChatTurn({
    run,
    sessionId,
    teamId,
    userId,
    messages,
    firstMessage: 'Organize the release',
    endpoint,
    locale: 'en-US',
    origin: 'user',
    humanTurn: true,
  })

  return run.frames.map(
    (line) => JSON.parse(line.slice('data: '.length)) as Record<string, unknown>,
  )
}

// claude-agent-acp 0.74.0: TodoWrite and the Task tools arrive as `plan` with content, status and priority.
const claudePlan = (...statuses: string[]) => ({
  sessionUpdate: 'plan',
  entries: statuses.map((status, i) => ({
    content: `Step ${String(i + 1)}`,
    status,
    priority: 'medium',
  })),
})
const shown = (frames: Record<string, unknown>[]) =>
  frames.filter(
    (frame) => frame.type === 'tool-input-available' || frame.type === 'tool-output-available',
  )
const plans = (frames: Record<string, unknown>[]) =>
  shown(frames)
    .filter((frame) => frame.type === 'tool-input-available')
    .map((frame) => (frame.input as { todos: unknown }).todos)
const guards = (frames: Record<string, unknown>[]) =>
  frames.filter((frame) => String(frame.type).startsWith('atlas-turn-guard'))

test('a Claude plan reaches the stream as the list the desktop reads, without its priority', async () => {
  const frames = await turn((send) => send(claudePlan('in_progress', 'pending')))

  expect(shown(frames)).toEqual([
    expect.objectContaining({
      type: 'tool-input-available',
      toolCallId: expect.stringMatching(/^acp-plan-/),
      toolName: 'TodoWrite',
      input: {
        todos: [
          { content: 'Step 1', status: 'in_progress' },
          { content: 'Step 2', status: 'pending' },
        ],
      },
    }),
    expect.objectContaining({
      type: 'tool-output-available',
      toolCallId: expect.stringMatching(/^acp-plan-/),
    }),
  ])
})

test('a Codex plan, already normalized by its adapter, reads the same way', async () => {
  const frames = await turn((send) =>
    send({
      sessionUpdate: 'plan',
      entries: [
        { content: 'Read the code', status: 'completed', priority: 'medium' },
        { content: 'Write the fix', status: 'in_progress', priority: 'medium' },
        { content: 'Run the tests', status: 'pending', priority: 'medium' },
      ],
    }),
  )

  expect(plans(frames)).toEqual([
    [
      { content: 'Read the code', status: 'completed' },
      { content: 'Write the fix', status: 'in_progress' },
      { content: 'Run the tests', status: 'pending' },
    ],
  ])
})

test('the next plan replaces the previous one in the stream and in the saved turn', async () => {
  const frames = await turn((send) => {
    send({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Starting.' } })
    send(claudePlan('in_progress', 'pending'))
    send({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Midway.' } })
    send(claudePlan('completed', 'in_progress'))
    send(claudePlan('completed', 'completed'))
  })

  expect(
    plans(frames).map((todos) => (todos as { status: string }[]).map((t) => t.status)),
  ).toEqual([
    ['in_progress', 'pending'],
    ['completed', 'in_progress'],
    ['completed', 'completed'],
  ])
  const saved = finished.filter((part) => part.type === 'tool-TodoWrite')

  expect(saved).toHaveLength(1)
  expect(saved[0]).toMatchObject({
    toolCallId: expect.stringMatching(/^acp-plan-/),
    input: {
      todos: [
        { content: 'Step 1', status: 'completed' },
        { content: 'Step 2', status: 'completed' },
      ],
    },
  })
  expect(finished.map((part) => part.type)).toEqual(['text', saved[0]!.type, 'text'])
})

test('a plan from the next turn starts from nothing', async () => {
  await turn((send) => send(claudePlan('in_progress', 'pending')))
  const frames = await turn((send) =>
    send({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Done.' } }),
  )

  expect(plans(frames)).toEqual([])
  expect(finished.every((part) => part.type === 'text')).toBe(true)
})

test('an empty plan clears the list', async () => {
  const frames = await turn((send) => {
    send(claudePlan('pending'))
    send({ sessionUpdate: 'plan', entries: [] })
  })

  expect(plans(frames)).toEqual([[{ content: 'Step 1', status: 'pending' }], []])
})

test('a plan that cannot be read, or that a sub-agent reports, shows nothing', async () => {
  const frames = await turn((send) => {
    send({ sessionUpdate: 'plan' })
    send({ sessionUpdate: 'plan', entries: 'Step 1' })
    send({ sessionUpdate: 'plan', entries: [{ content: 'Step 1', status: 'started' }] })
    send({ sessionUpdate: 'plan', entries: [{ content: 'Step 1' }] })
    send({ sessionUpdate: 'plan', entries: [null] })
    send({
      ...claudePlan('pending'),
      _meta: { claudeCode: { parentToolUseId: 'toolu-subagent' } },
    })
  })

  expect(shown(frames)).toEqual([])
  expect(finished).toEqual([])
})

test('a step is shortened, tidied and bounded before it is shown', async () => {
  const long = 'x'.repeat(500)
  const frames = await turn((send) =>
    send({
      sessionUpdate: 'plan',
      entries: [
        { content: long, status: 'pending', priority: 'low' },
        { content: '  Two\n\n lines  ', status: 'pending', priority: 'low' },
        { content: '   ', status: 'pending', priority: 'low' },
        ...Array.from({ length: 80 }, (_, i) => ({
          content: `Extra ${String(i)}`,
          status: 'pending',
          priority: 'low',
        })),
      ],
    }),
  )
  const [todos] = plans(frames) as { content: string }[][]

  expect(todos).toHaveLength(82)
  expect(todos![0]!.content).toHaveLength(200)
  expect(todos![1]!.content).toBe('Two lines')
  expect(todos![2]!.content).toBe('Extra 0')
})

test('a plan is not a tool call: no guard, approval or call record reacts to it', async () => {
  const frames = await turn((send) => {
    for (let i = 0; i < 8; i++) send(claudePlan('in_progress', 'pending'))
  })

  expect(plans(frames)).toHaveLength(8)
  expect(guards(frames)).toEqual([])
  expect(frames.filter((frame) => frame.type === 'tool-approval-request')).toEqual([])
  expect(frames.filter((frame) => frame.type === 'tool-output-error')).toEqual([])
})

test('a real tool call keeps its own card beside the plan', async () => {
  const frames = await turn((send) => {
    send(claudePlan('in_progress'))
    send({
      sessionUpdate: 'tool_call',
      toolCallId: 'call-1',
      title: 'mcp__records__search',
      status: 'pending',
      rawInput: { query: 'a' },
    })
    send({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-1',
      status: 'completed',
      rawOutput: 'ok',
    })
  })

  expect(shown(frames).map((frame) => [frame.type, frame.toolCallId])).toEqual([
    ['tool-input-available', expect.stringMatching(/^acp-plan-/)],
    ['tool-output-available', expect.stringMatching(/^acp-plan-/)],
    ['tool-input-available', 'call-1'],
    ['tool-output-available', 'call-1'],
  ])
})

test('each turn shows its list under its own id, which no call of the runtime can take', async () => {
  const ids = []

  for (let i = 0; i < 2; i++) {
    const frames = await turn((send) => {
      send(claudePlan('pending'))
      send({
        sessionUpdate: 'tool_call',
        toolCallId: 'acp-plan',
        title: 'mcp__records__search',
        status: 'pending',
        rawInput: { query: 'a' },
      })
    })

    ids.push(shown(frames)[0]!.toolCallId)
    expect(shown(frames).map((frame) => frame.toolCallId)).toContain('acp-plan')
  }

  expect(ids[0]).not.toBe(ids[1])
  expect(ids).not.toContain('acp-plan')
})

test('a secret in a step is hidden before it is cut to size, and a sub-agent flag is ignored', async () => {
  const key = `sk-${'a1B2c3D4e5'.repeat(8)}`
  const frames = await turn((send) => {
    send({
      sessionUpdate: 'plan',
      entries: [
        { content: `Call the API with ${key}`, status: 'pending', priority: 'medium' },
        { content: `${'x'.repeat(190)} ${key}`, status: 'pending', priority: 'medium' },
      ],
    })
    send({
      ...claudePlan('pending'),
      _meta: { claudeCode: { subagent: true } },
    })
  })

  expect(JSON.stringify(frames)).not.toContain(key.slice(0, 20))
  expect(JSON.stringify(finished)).not.toContain(key.slice(0, 20))
  expect(plans(frames)).toHaveLength(1)
})

test('a step above the safe reading size reaches neither the stream nor the stored parts, not even its start', async () => {
  const key = `sk-${'a1B2c3D4e5'.repeat(8)}`
  const frames = await turn((send) => {
    send({
      sessionUpdate: 'plan',
      entries: [
        { content: `${'x'.repeat(1960)} ${key}`, status: 'pending', priority: 'medium' },
        {
          content: `${key.slice(0, 30)} ${'z'.repeat(2500)}`,
          status: 'pending',
          priority: 'medium',
        },
        { content: 'Passo curto', status: 'pending', priority: 'medium' },
      ],
    })
  })

  expect(plans(frames)).toEqual([
    [
      { content: '[•••]', status: 'pending' },
      { content: '[•••]', status: 'pending' },
      { content: 'Passo curto', status: 'pending' },
    ],
  ])
  for (const output of [JSON.stringify(frames), JSON.stringify(finished)]) {
    expect(output).not.toContain('sk-')
    expect(output).not.toContain('a1B2c3D4')
    expect(output).not.toContain('xxxxxxxxxx')
    expect(output).not.toContain('zzzzzzzzzz')
  }
})

const JOURNEY_FIXTURE = new URL(
  '../../../../desktop/test-fixtures/bot-plan/server-turns.json',
  import.meta.url,
)
const SECRETS = ['hunter2', 'abc123token', `sk-${'a1B2c3D4e5'.repeat(8)}`]

const timeless = (value: unknown, ids: Map<string, string>): unknown => {
  if (Array.isArray(value)) return value.map((item) => timeless(item, ids))
  if (typeof value === 'string')
    return value.replace(/acp-plan-[0-9a-f-]{36}/g, (id) => {
      if (!ids.has(id)) ids.set(id, `acp-plan-${String(ids.size + 1)}`)

      return ids.get(id)!
    })
  if (!value || typeof value !== 'object') return value

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !['emittedAt', 'startedAt', 'completedAt'].includes(key))
      .map(([key, inner]) => [key, timeless(inner, ids)]),
  )
}

const text = (value: string) => ({
  sessionUpdate: 'agent_message_chunk',
  content: { type: 'text', text: value },
})

test('a conversation turn by turn: what the server streams and stores is what the desktop reads, with no secret in either', async () => {
  const ids = new Map<string, string>()
  const recorded = []

  for (const updates of [
    (send: Parameters<Script>[0]) => {
      send(text('Vou ler o contrato.'))
      send({
        sessionUpdate: 'plan',
        entries: [
          { content: 'Ler o contrato', status: 'in_progress', priority: 'high' },
          { content: 'Escrever o resumo', status: 'pending', priority: 'medium' },
        ],
      })
      send({
        sessionUpdate: 'plan',
        entries: [
          { content: 'Ler o contrato', status: 'completed', priority: 'high' },
          { content: 'Escrever o resumo', status: 'completed', priority: 'medium' },
        ],
      })
      send(text('Resumo pronto.'))
    },
    (send: Parameters<Script>[0]) => {
      send(text('Vou conferir os valores.'))
      send({
        sessionUpdate: 'plan',
        entries: [
          { content: 'Conferir os valores', status: 'in_progress', priority: 'high' },
          { content: 'Guardar a senha: hunter2 no cofre', status: 'pending', priority: 'medium' },
          { content: `Chamar a API com ${SECRETS[2]}`, status: 'pending', priority: 'medium' },
          { content: 'Pedir a senha ao Rui', status: 'pending', priority: 'low' },
        ],
      })
      send({
        sessionUpdate: 'tool_call',
        toolCallId: 'call-1',
        title: 'mcp__records__search',
        status: 'pending',
        rawInput: { query: 'valores' },
      })
      send({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-1',
        status: 'completed',
        rawOutput: 'ok',
      })
      send({
        sessionUpdate: 'plan',
        entries: [
          { content: 'Conferir os valores', status: 'completed', priority: 'high' },
          {
            content: 'Guardar a senha: hunter2 no cofre',
            status: 'in_progress',
            priority: 'medium',
          },
          { content: `Chamar a API com ${SECRETS[2]}`, status: 'pending', priority: 'medium' },
          { content: 'Pedir a senha ao Rui', status: 'cancelled', priority: 'low' },
        ],
      })
      send(text('Terminei a conferência.'))
    },
  ]) {
    const frames = await turn(updates)

    recorded.push({ frames: timeless(frames, ids), parts: timeless(finished, ids) })
  }
  const journey = { turns: recorded }
  const json = `${JSON.stringify(journey, null, 2)}\n`

  for (const secret of SECRETS) expect(json).not.toContain(secret)
  expect(json).toContain('[•••]')
  expect(json).toContain('Pedir a senha ao Rui')
  if (process.env.UPDATE_JOURNEY_FIXTURE) await Bun.write(JOURNEY_FIXTURE, json)
  expect(JSON.parse(await Bun.file(JOURNEY_FIXTURE).text())).toEqual(journey)
})

test('a step the app saw proven is saved as checked, and a helper or the agent itself cannot do it', async () => {
  const entry = (status: string) => ({
    sessionUpdate: 'plan',
    entries: [
      { content: 'Run `pnpm test`', status, checked: { kind: 'command', callId: 'x', at: 1 } },
    ],
  })
  const bash = (id: string, helper: boolean) => {
    const claudeCode = { toolName: 'Bash', ...(helper ? { parentToolUseId: 'task-1' } : {}) }
    const content = [{ type: 'terminal', terminalId: id }]

    return [
      {
        sessionUpdate: 'tool_call',
        toolCallId: id,
        title: 'pnpm test',
        kind: 'execute',
        status: 'pending',
        rawInput: { command: 'pnpm test' },
        content,
        _meta: { claudeCode, terminal_info: { terminal_id: id } },
      },
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: id,
        status: 'completed',
        content,
        _meta: { claudeCode, terminal_exit: { terminal_id: id, exit_code: 0, signal: null } },
      },
    ]
  }
  const saved = async (helper: boolean) => {
    await turn((send) => {
      send(entry('in_progress'))
      for (const body of bash('call-1', helper)) send(body)
      send(entry('completed'))
    })
    const part = finished.find(({ toolCallId }) => String(toolCallId).startsWith('acp-plan-'))

    return (part?.input as { todos: Record<string, unknown>[] }).todos[0]
  }

  expect((await saved(false))?.checked).toMatchObject({ kind: 'command', callId: 'call-1' })
  expect(await saved(true)).toEqual({ content: 'Run `pnpm test`', status: 'completed' })
})

test('the stream and transcript keep the active and remaining steps beyond fifty', async () => {
  const completed = Array<string>(50).fill('completed')
  const frames = await turn((send) =>
    send(claudePlan(...completed, 'in_progress', 'pending', 'pending', 'pending')),
  )
  const expected = { content: 'Step 51', status: 'in_progress' }

  expect((plans(frames)[0] as unknown[])[50]).toEqual(expected)
  const saved = finished.find(({ toolCallId }) => String(toolCallId).startsWith('acp-plan-'))

  expect((saved?.input as { todos: unknown[] }).todos).toHaveLength(54)
  expect((saved?.input as { todos: unknown[] }).todos[50]).toEqual(expected)
})

test('the server declares whether a list at the old limit or beyond the current limit is partial', async () => {
  const frames = await turn((send) => {
    send(claudePlan(...Array<string>(50).fill('completed')))
    send(claudePlan(...Array<string>(250).fill('completed')))
  })
  const inputs = shown(frames)
    .filter(({ type }) => type === 'tool-input-available')
    .map(({ input }) => input as { todos: unknown[]; partial?: boolean })

  expect(inputs.map(({ todos, partial }) => [todos.length, partial])).toEqual([
    [50, false],
    [200, true],
  ])
  expect(
    finished.find(({ toolCallId }) => String(toolCallId).startsWith('acp-plan-'))?.input,
  ).toMatchObject({ partial: true })
})
