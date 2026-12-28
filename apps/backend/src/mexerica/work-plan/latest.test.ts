import { expect, test } from 'bun:test'

import { latestWorkPlan } from './latest'

import type { WorkPlanSource } from './latest'

const CHAT = { sessionId: 'chat-1', userId: 'ana' }
const FAKE_KEY = `sk-${'a1B2c3D4e5'.repeat(8)}`

const plan = (id: string, ...todos: unknown[]) => ({
  type: 'tool',
  toolCallId: `acp-plan-${id}`,
  toolName: 'TodoWrite',
  state: 'output-available',
  input: { todos },
})
const frame = (event: Record<string, unknown>) => `data: ${JSON.stringify(event)}\n\n`
const called = (toolCallId: string, input: unknown = {}) =>
  frame({ type: 'tool-input-available', toolCallId, toolName: 'Bash', input })
const old = { content: 'Ler o contrato', status: 'completed', callId: 'call-1' }
const stored = {
  messageId: 'a1',
  index: 4,
  parts: [
    { type: 'text', text: 'conteúdo da resposta' },
    { type: 'tool', toolCallId: 'call-1', toolName: 'Bash', input: { command: 'cat x' } },
    plan('1', old),
  ],
}

const from = (fields: Partial<WorkPlanSource> = {}): WorkPlanSource => ({
  frames: () => Promise.resolve(null),
  stored: () => Promise.resolve(stored),
  newer: () => Promise.resolve(false),
  ...fields,
})

test('at rest the stored list comes with its message, its calls and nothing else of the answer', async () => {
  expect(await latestWorkPlan(CHAT, from())).toEqual({
    running: false,
    steps: [old],
    message: { id: 'a1', index: 4 },
  } as never)
})

test('a list followed by a newer turn is told apart as an earlier one', async () => {
  const read = await latestWorkPlan(CHAT, from({ newer: () => Promise.resolve(true) }))

  expect(read?.earlier).toBe(true)
})

test('a running turn shows its own newest list and counts its calls, not the lists', async () => {
  const now = { content: 'Escrever', status: 'in_progress' }
  const frames = [
    called('call-8'),
    called('acp-plan-2', { todos: [{ content: 'Escrever', status: 'pending' }] }),
    called('call-9'),
    called('call-9', { command: 'ls' }),
    called('acp-plan-2', { todos: [now] }),
  ]

  expect(await latestWorkPlan(CHAT, from({ frames: () => Promise.resolve({ frames }) }))).toEqual({
    running: true,
    steps: [now],
    actions: 2,
  } as never)
})

test('a running turn without a list never takes the last one as its own', async () => {
  const frames = () => Promise.resolve({ frames: [called('call-9')] })

  expect(await latestWorkPlan(CHAT, from({ frames }))).toMatchObject({
    running: true,
    actions: 1,
    earlier: true,
    message: { id: 'a1' },
  })
  expect(await latestWorkPlan(CHAT, from({ frames, stored: () => Promise.resolve(null) }))).toEqual(
    { running: true, actions: 1, steps: [] },
  )
})

test('a list the running turn cleared stays cleared', async () => {
  const frames = () => Promise.resolve({ frames: [called('acp-plan-2', { todos: [] })] })

  expect(await latestWorkPlan(CHAT, from({ frames }))).toEqual({
    running: true,
    steps: [],
    actions: 0,
  })
})

test('a turn whose end is already in the frames is read from what was stored', async () => {
  const frames = () =>
    Promise.resolve({
      frames: [called('acp-plan-1', { todos: [old] }), frame({ type: 'atlas-turn-complete' })],
    })

  expect(await latestWorkPlan(CHAT, from({ frames }))).toMatchObject({
    running: false,
    message: { id: 'a1' },
  })
})

test('a secret in a stored step is masked again on the way out', async () => {
  const parts = [plan('1', { content: `Usar a chave ${FAKE_KEY}`, status: 'completed' })]
  const read = await latestWorkPlan(
    CHAT,
    from({ stored: () => Promise.resolve({ ...stored, parts }) }),
  )

  expect(JSON.stringify(read)).not.toContain(FAKE_KEY)
  expect(read?.steps).toHaveLength(1)
})

test('a conversation that never had a list answers null', async () => {
  expect(await latestWorkPlan(CHAT, from({ stored: () => Promise.resolve(null) }))).toBeNull()
})

test('a turn read only in part claims neither a count nor an earlier list', async () => {
  const frames = () => Promise.resolve({ frames: [called('call-9')], cut: true })

  expect(await latestWorkPlan(CHAT, from({ frames }))).toEqual({ running: true, steps: [] })
})

test('a check travels with its finished step, and only in the shape the app writes', async () => {
  const checked = { kind: 'command', callId: 'c1', at: 5 }
  const parts = [
    plan(
      '1',
      { ...old, checked },
      { ...old, status: 'pending', checked },
      { ...old, checked: { kind: 'word', callId: 'c1', at: 5 } },
      { ...old, checked: { ...checked, output: 'x' } },
    ),
  ]
  const read = await latestWorkPlan(
    CHAT,
    from({ stored: () => Promise.resolve({ ...stored, parts }) }),
  )

  expect(read?.steps.map((step) => step.checked)).toEqual([
    checked,
    undefined,
    undefined,
    checked,
  ] as never)
})

test('past the old limit a stored list retains every step and knows if some were lost', async () => {
  const todos = Array.from({ length: 104 }, (_, i) => ({
    content: `Step ${i + 1}`,
    status: i < 50 ? ('completed' as const) : ('pending' as const),
  }))
  const get = (input: { todos: typeof todos; partial?: boolean }) =>
    latestWorkPlan(
      CHAT,
      from({
        stored: () =>
          Promise.resolve({
            messageId: 'long-plan',
            index: 8,
            parts: [{ ...plan('long'), input }],
          }),
      }),
    )

  const all = await get({ todos })

  expect(all?.steps).toEqual(todos)
  expect(all?.partial).toBeUndefined()
  expect((await get({ todos: todos.slice(0, 50) }))?.partial).toBe(true)
  expect((await get({ todos: todos.slice(0, 50), partial: false }))?.partial).toBe(false)
})
