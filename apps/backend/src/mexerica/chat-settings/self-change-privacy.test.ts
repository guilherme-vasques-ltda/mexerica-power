import { expect, test } from 'bun:test'

import {
  withoutStoredInstructions,
  withoutToolOutputs,
} from '@/lib/agent/db/transcript-tool-output'

import { withoutBotInstructionsFrame } from './self-change-privacy'

const before = 'Earlier private brief.'
const after = 'New private brief.'
const result = {
  updated: ['title', 'instructions'],
  changes: { name: { from: 'A', to: 'B' }, instructions: { from: before, to: after } },
}
const shown = { updated: ['title', 'instructions'], changes: { name: { from: 'A', to: 'B' } } }

test("a stored update_self keeps neither the Bot's earlier nor its new instructions", () => {
  const parts = withoutToolOutputs([
    {
      type: 'tool-update_self',
      toolCallId: 'a',
      input: { name: 'B', instructions: after },
      output: result,
    },
    {
      type: 'dynamic-tool',
      toolName: 'mcp__nuphos__update_self',
      toolCallId: 'b',
      input: { instructions: after },
      output: [{ type: 'text', text: JSON.stringify(result) }],
    },
    { type: 'tool', toolName: 'update_self', toolCallId: 'c', output: JSON.stringify(result) },
    {
      type: 'tool',
      toolName: 'update_self',
      toolCallId: 'd',
      output: { content: [{ type: 'text', text: JSON.stringify(result) }] },
    },
  ])

  expect(JSON.stringify(parts)).not.toContain('private brief')
  // The output is not stored at all anymore (the origin stopped persisting it), which is
  // stricter than the redacted `shown` result this used to expect; inputs stay redacted.
  expect(parts[0]).toEqual({
    type: 'tool-update_self',
    toolCallId: 'a',
    input: { name: 'B' },
  })
  expect(parts[2]).toEqual({ type: 'tool', toolName: 'update_self', toolCallId: 'c' })
})

test('other tools are stored as before', () => {
  const part = {
    type: 'tool',
    toolName: 'render_chart',
    toolCallId: 'e',
    input: { instructions: after },
    output: { changes: { instructions: { from: before, to: after } } },
  }

  expect(withoutToolOutputs([part])).toEqual([part])
})

test('a streamed update_self frame is redacted with or without its id, and only until it answers', () => {
  const run = {}
  const frame = (payload: Record<string, unknown>) => `data: ${JSON.stringify(payload)}\n\n`

  expect(
    withoutBotInstructionsFrame(
      run,
      frame({
        type: 'tool-input-available',
        toolName: 'update_self',
        input: { instructions: after },
      }),
    ),
  ).not.toContain('private brief')
  withoutBotInstructionsFrame(
    run,
    frame({ type: 'tool-input-available', toolCallId: 'x', toolName: 'update_self', input: {} }),
  )
  withoutBotInstructionsFrame(
    run,
    frame({ type: 'tool-output-available', toolCallId: 'x', output: shown }),
  )
  const reused = frame({ type: 'tool-input-delta', toolCallId: 'x', inputTextDelta: 'ls' })

  expect(withoutBotInstructionsFrame(run, reused)).toBe(reused)
})

const proposal = { setting: 'bot.instructions', value: after }
const proposed = { proposalId: 'p', setting: 'bot.instructions', target: 'Ada', before, after }
const read = {
  settings: [
    { id: 'bot.name', change: 'propose', current: 'Ada' },
    { id: 'bot.instructions', change: 'propose', current: before },
  ],
}

test('a stored proposal of new instructions, or a read of them, keeps no text', () => {
  const stored = withoutToolOutputs([
    { type: 'tool-mexerica_settings_propose', toolCallId: 'a', input: proposal },
    {
      type: 'dynamic-tool',
      toolName: 'mcp__nuphos-tools__mexerica_settings_propose',
      toolCallId: 'b',
      input: JSON.stringify(proposal),
    },
  ])

  expect(JSON.stringify(stored)).not.toContain('private brief')
  expect(stored[0]).toEqual({
    type: 'tool-mexerica_settings_propose',
    toolCallId: 'a',
    input: { setting: 'bot.instructions' },
  })
  const old = {
    messageId: 'm',
    parts: [
      { type: 'text', text: 'Done.' },
      {
        type: 'tool',
        toolName: 'mexerica_settings_propose',
        input: proposal,
        output: { content: [{ type: 'text', text: JSON.stringify(proposed) }] },
      },
      { type: 'tool', toolName: 'mexerica_settings_read', input: {}, output: read },
    ],
  }
  const shownOld = withoutStoredInstructions(old)

  expect(JSON.stringify(shownOld)).not.toContain('private brief')
  expect(shownOld.parts[0]).toEqual(old.parts[0])
  expect(JSON.stringify(shownOld)).toContain('"current":"Ada"')
})

test('a proposal of any other setting is stored as before', () => {
  const part = {
    type: 'tool-mexerica_settings_propose',
    toolCallId: 'a',
    input: { setting: 'bot.name', value: 'Ada' },
  }

  expect(withoutToolOutputs([part])).toEqual([part])
})

test('the live frames of a proposal and of a read carry no instructions', () => {
  const run = {}
  const frame = (payload: Record<string, unknown>) =>
    withoutBotInstructionsFrame(run, `data: ${JSON.stringify(payload)}\n\n`)
  const start = (toolCallId: string, toolName: string, input: unknown) =>
    frame({ type: 'tool-input-available', toolCallId, toolName, input })
  const text = (value: unknown) => [{ type: 'text', text: JSON.stringify(value) }]

  expect(start('a', 'mexerica_settings_propose', proposal)).not.toContain('private brief')
  expect(
    frame({ type: 'tool-input-delta', toolCallId: 'a', inputTextDelta: 'New' }),
  ).toBeUndefined()
  const answered = frame({ type: 'tool-output-available', toolCallId: 'a', output: text(proposed) })

  expect(answered).not.toContain('private brief')
  expect(answered).toContain('proposalId')
  start('b', 'mcp__nuphos-tools__mexerica_settings_read', {})
  const listed = frame({ type: 'tool-output-available', toolCallId: 'b', output: text(read) })

  expect(listed).not.toContain('private brief')
  expect(listed).toContain('Ada')
})
