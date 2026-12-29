import { expect, test } from 'bun:test'

import { approvalCardOf } from '@/lib/claude-code-preview/openab-permission-card'

const closes = (name: string) =>
  approvalCardOf({ toolCallId: 'call', name, title: name, rawInput: {} }, undefined, false)
    .chatClosable

test('every built-in tool that changes files closes with a new message', () => {
  expect(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].filter((name) => !closes(name))).toEqual([])
})

test('a tool outside the list keeps its own policy', () => {
  expect(closes('Example')).toBe(false)
})
