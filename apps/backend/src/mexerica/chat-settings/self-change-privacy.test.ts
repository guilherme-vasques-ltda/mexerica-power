import { expect, test } from 'bun:test'

import { withoutToolOutputs } from '@/lib/agent/db/transcript-tool-output'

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
