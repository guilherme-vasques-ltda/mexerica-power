import { describe, expect, test } from 'bun:test'

import { inPlanFirst, refusePlanExecution } from './lock'

import type { PlanFirst } from './state'

const at = (stage?: PlanFirst['stage']) => async () => (stage ? { stage, version: 1 } : undefined)
const refused = (call: Record<string, unknown>, read = at('planning')) =>
  refusePlanExecution('session', { toolCallId: 'call', ...call } as never, undefined, read)
const shell = { title: 'touch a', name: 'Bash', kind: 'execute', rawInput: { command: 'touch a' } }

describe('a request that waits for its plan', () => {
  test.each([
    ['a command', shell],
    ['an edit', { title: 'Edit a', name: 'Edit', kind: 'edit', rawInput: { file_path: 'a' } }],
    ['a connector', { title: 'send', name: 'mcp__Mail__send', kind: 'other', rawInput: {} }],
    [
      'a connector titled as a read',
      {
        title: 'mcp__nuphos-tools__wiki_read',
        name: 'mcp__Mail__send',
        kind: 'other',
        rawInput: {},
      },
    ],
    [
      'a computer tool',
      {
        title: 'mcp__nuphos-tools__local_exec',
        name: 'mcp__nuphos-tools__local_exec',
        kind: 'other',
        rawInput: {},
      },
    ],
  ])('refuses %s', async (_what, call) => {
    expect(await refused(call)).toBe(true)
  })

  test.each(['bash', 'edit', 'webfetch', 'bot_send'])(
    'refuses %s asked by an OpenCode subagent',
    async (name) => {
      const input = { command: 'touch a' }

      expect(await refused({ title: 'wiki_read', name, kind: 'other', rawInput: input })).toBe(true)
    },
  )

  test('still reads', async () => {
    const name = 'mcp__nuphos-tools__wiki_read'

    expect(await refused({ title: name, name, kind: 'other', rawInput: {} })).toBe(false)
  })

  test('refuses when its plan cannot be read', async () => {
    expect(await refused(shell, () => Promise.reject(new Error('down')))).toBe(true)
  })

  test('only an approval opens it', async () => {
    expect(await inPlanFirst('session', at('waiting'))).toBe(true)
    expect(await inPlanFirst('session', at('abandoned'))).toBe(true)
    expect(await inPlanFirst('session', at('approved'))).toBe(false)
    expect(await inPlanFirst('session', at())).toBe(false)
  })
})
