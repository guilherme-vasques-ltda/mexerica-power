import { expect, test } from 'bun:test'

import { parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'

import { watchActing } from './watch'

import type { ToolUpdate } from '@/mexerica/run-proof/call'

const claude = (toolName: string, extra: Record<string, unknown> = {}) => ({
  sessionUpdate: 'tool_call',
  status: 'pending',
  _meta: { claudeCode: { toolName } },
  ...extra,
})
const codex = (kind: string, extra: Record<string, unknown> = {}) => ({
  sessionUpdate: 'tool_call',
  kind,
  status: 'in_progress',
  ...extra,
})

function actedAfter(...calls: Record<string, unknown>[]) {
  const watch = watchActing()

  for (const call of calls) watch.tool(parseToolUpdate('call', call) as ToolUpdate)

  return watch.acted()
}

test.each([
  ['a file read', claude('Read', { title: 'Read a.ts', kind: 'read' })],
  ['a search', claude('Grep', { title: 'grep x', kind: 'search' })],
  ['a web page', claude('WebFetch', { title: 'Fetch', kind: 'fetch' })],
  ['a tool lookup', claude('ToolSearch', { title: 'ToolSearch', kind: 'other' })],
  ['reading a chat', { title: 'mcp__nuphos-tools__channel_read', rawInput: { channelId: 'c' } }],
  ['a search with no tool name', codex('search', { title: 'Search x' })],
])('%s is not acting', (_what, call) => {
  expect(actedAfter(call)).toBe(false)
})

test.each([
  ['a file write', claude('Write', { title: 'Write a.ts', kind: 'edit' })],
  ['a command', claude('Bash', { title: 'ls', kind: 'execute', rawInput: { command: 'ls' } })],
  ['a command named as a read', codex('read', { title: 'cat a', rawInput: { command: 'cat a' } })],
  ['a post in a chat', { title: 'mcp__nuphos-tools__channel_post', rawInput: { text: 'x' } }],
  ['another service, even to look', { title: 'mcp__mail__search', rawInput: {} }],
  ['a helper', claude('Task', { title: 'Task', kind: 'think' })],
  ['a call nothing tells apart', { title: 'send_email', rawInput: { to: 'a' } }],
])('%s is acting', (_what, call) => {
  expect(actedAfter(call)).toBe(true)
})

test('a later update that says less does not undo what the call is', () => {
  const read = { title: 'mcp__nuphos-tools__channel_read', rawInput: { channelId: 'c' } }

  expect(actedAfter(read, { sessionUpdate: 'tool_call_update', status: 'completed' })).toBe(false)
})

test('a call refused before it ran is not acting, and one beside it still is', () => {
  const refused = claude('Bash', {
    rawInput: { command: 'rm a' },
    _meta: { claudeCode: { toolName: 'Bash', nonExecutionKind: 'rejected' } },
  })

  expect(actedAfter(refused)).toBe(false)
  const watch = watchActing()

  watch.tool(parseToolUpdate('refused', refused) as ToolUpdate)
  watch.tool(parseToolUpdate('ran', claude('Write', { title: 'Write a' })) as ToolUpdate)
  expect(watch.acted()).toBe(true)
})
