import { expect, test } from 'bun:test'

import { relativeFile, workspaceRoot } from './activity'
import { observeFileTouchTurn } from './turn'

import { deliverOpenAbSessionUpdate } from '@/lib/claude-code-preview/openab-acp-updates'

import type { FileTouch } from './activity'

test('normalizes paths without traversing out of the workspace or accepting another drive', () => {
  expect(workspaceRoot('/checkout/src/../')).toBe('/checkout')
  expect(relativeFile('/checkout', './a/b')).toBe('a/b')
  expect(relativeFile('/checkout', 'a/../a/b')).toBe('a/b')
  expect(relativeFile('/checkout', '/checkout/a/b')).toBe('a/b')
  expect(relativeFile('/checkout', 'a/../../checkout/b')).toBeUndefined()
  expect(relativeFile('/checkout', '/checkout/../checkout/b')).toBeUndefined()
  expect(relativeFile('/checkout', '/checkout-other/b')).toBeUndefined()
  expect(relativeFile('/checkout', 'a/\nignored')).toBeUndefined()
  expect(workspaceRoot('C:\\checkout\\src\\..\\')).toBe('C:/checkout')
  expect(relativeFile('C:/checkout', 'c:\\checkout\\src\\a.ts')).toBe('src/a.ts')
  expect(relativeFile('C:/checkout', '.\\src\\a.ts')).toBe('src/a.ts')
  expect(relativeFile('C:/checkout', 'D:\\checkout\\src\\a.ts')).toBeUndefined()
  expect(relativeFile('C:/checkout', 'C:src\\a.ts')).toBeUndefined()
  expect(relativeFile('C:/checkout', 'src\\a.ts:stream')).toBeUndefined()
  expect(workspaceRoot('')).toBeUndefined()
})

test('observes distinct completed ACP file operations, including partial updates and multi-edits', () => {
  const seen: FileTouch[] = []
  const observe = observeFileTouchTurn('/checkout', (touch) => seen.push(touch))

  function frame(toolCallId: string, payload: Record<string, unknown>) {
    deliverOpenAbSessionUpdate({
      cancelledSessions: new Set(),
      params: { sessionId: 'fixture', update: { toolCallId, ...payload } },
      pending: [{ onAgentUpdate: observe }],
      notify: () => {},
    })
  }

  frame('1', {
    sessionUpdate: 'tool_call',
    title: 'Read',
    status: 'in_progress',
    rawInput: { file_path: './a.ts', offset: 10, limit: 31 },
  })
  expect(seen).toEqual([])
  frame('1', { sessionUpdate: 'tool_call_update', status: 'completed' })
  frame('1', { sessionUpdate: 'tool_call_update', status: 'completed' })
  frame('2', {
    sessionUpdate: 'tool_call',
    kind: 'edit',
    title: 'Editing files',
    content: [{ type: 'diff', path: '/checkout/b.ts', newText: 'ignored' }],
    status: 'in_progress',
  })
  frame('2', { sessionUpdate: 'tool_call_update', status: 'completed' })
  frame('3', {
    sessionUpdate: 'tool_call',
    _meta: { claudeCode: { toolName: 'MultiEdit' } },
    rawInput: {
      file_path: '/checkout/c.ts',
      edits: [
        { start_line: 20, end_line: 25 },
        { start_line: 30, end_line: 35 },
      ],
    },
    status: 'completed',
  })
  frame('4', {
    sessionUpdate: 'tool_call',
    title: 'Edit',
    rawInput: { file_path: '/checkout/d.ts', old_string: 'not location evidence' },
    status: 'completed',
  })
  expect(seen).toEqual([
    { path: 'a.ts', mode: 'read', range: [10, 40] },
    { path: 'b.ts', mode: 'write', range: undefined },
    { path: 'c.ts', mode: 'write', range: [20, 25] },
    { path: 'c.ts', mode: 'write', range: [30, 35] },
    { path: 'd.ts', mode: 'write', range: undefined },
  ])
})

test.each([true, false])(
  'uses Claude edit hook ranges when the hook comes after completion: %s',
  (late) => {
    const seen: FileTouch[] = []
    const observe = observeFileTouchTurn('/checkout', (touch) => seen.push(touch))
    const frame = (update: Record<string, unknown>) =>
      deliverOpenAbSessionUpdate({
        cancelledSessions: new Set(),
        params: { sessionId: 'fixture', update: { toolCallId: 'edit', ...update } },
        pending: [{ onAgentUpdate: observe }],
        notify: () => {},
      })
    const completed = { sessionUpdate: 'tool_call_update', status: 'completed' }
    const hook = {
      sessionUpdate: 'tool_call_update',
      _meta: {
        claudeCode: {
          toolName: 'Edit',
          toolResponse: {
            filePath: '/checkout/a.ts',
            structuredPatch: [
              {
                oldStart: 18,
                lines: [' context', ' context', '-old', '+new', ' context', '-old2'],
              },
            ],
          },
        },
      },
    }

    frame({
      sessionUpdate: 'tool_call',
      kind: 'edit',
      _meta: { claudeCode: { toolName: 'Edit' } },
      rawInput: { file_path: '/checkout/a.ts', old_string: 'old', new_string: 'new' },
    })
    if (late) frame(completed)
    frame(hook)
    if (!late) frame(completed)
    observe.finish()
    expect(seen).toEqual([
      { path: 'a.ts', mode: 'write', range: [20, 20] },
      { path: 'a.ts', mode: 'write', range: [22, 22] },
    ])
  },
)

test('ignores failed, denied, cancelled, unrecognized, outside, and shell tool calls', () => {
  const seen: FileTouch[] = []
  const observe = observeFileTouchTurn('/checkout', (touch) => seen.push(touch))
  const rawInput = { path: 'a.ts' }

  observe({
    kind: 'tool',
    acpCall: { started: true },
    title: 'Write',
    toolCallId: 'failed',
    status: 'in_progress',
    rawInput,
  })
  observe({
    kind: 'tool',
    acpCall: { started: false },
    title: '',
    toolCallId: 'failed',
    status: 'failed',
  })
  observe({
    kind: 'tool',
    acpCall: { started: false },
    title: 'Write',
    toolCallId: 'failed',
    status: 'completed',
    rawInput,
  })
  observe({
    kind: 'tool',
    acpCall: { started: true },
    title: 'Write',
    toolCallId: 'cancelled',
    status: 'cancelled',
    rawInput,
  })
  observe({
    kind: 'tool',
    acpCall: { started: true, tool: 'Edit', didNotRun: true },
    title: 'Edit',
    toolCallId: 'denied',
    status: 'completed',
    rawInput,
  })
  observe({
    kind: 'tool',
    acpCall: { started: true, tool: 'Bash' },
    title: 'Write',
    toolCallId: 'shell',
    status: 'completed',
    rawInput,
  })
  observe({
    kind: 'tool',
    acpCall: { started: true },
    title: 'Export',
    toolCallId: 'unknown',
    status: 'completed',
    rawInput,
  })
  observe({
    kind: 'tool',
    acpCall: { started: true },
    mcpToolId: 'mcp__fixture__edit',
    title: 'Edit',
    toolCallId: 'mcp',
    status: 'completed',
    rawInput,
  })
  observe({
    kind: 'tool',
    acpCall: { started: true },
    title: 'Write',
    toolCallId: 'outside',
    status: 'completed',
    rawInput: { path: '../a.ts' },
  })
  expect(seen).toEqual([])
})
