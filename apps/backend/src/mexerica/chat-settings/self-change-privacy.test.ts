import { expect, test } from 'bun:test'

import { withoutToolOutputs } from '@/lib/agent/db/transcript-tool-output'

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
  expect(parts[0]).toEqual({
    type: 'tool-update_self',
    toolCallId: 'a',
    input: { name: 'B' },
    output: shown,
  })
  expect((parts[2] as { output: string }).output).toBe(JSON.stringify(shown))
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
