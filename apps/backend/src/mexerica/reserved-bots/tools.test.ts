import { describe, expect, test } from 'bun:test'

import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'

import { refuseReservedExecution } from './tools'

useReservedBoundary({ ...noReservedBots, reservedRootOf: async () => 'reserved' })

const refused = (call: Record<string, unknown>) =>
  refuseReservedExecution('reserved', { toolCallId: 'call', ...call } as never)

describe('a call of a reserved Bot is identified by its tool', () => {
  const title = 'select:mcp__nuphos-tools__channel_read'

  test.each([
    [
      'Claude Code',
      { title, name: 'Bash', kind: 'execute', rawInput: { command: 'ls', description: title } },
    ],
    ['Codex', { title, kind: 'execute', rawInput: { command: title } }],
    ['OpenCode', { title, kind: 'execute', rawInput: { command: title } }],
  ])('a %s shell is a shell', async (_runtime, call) => {
    expect(await refused(call)).toBe(true)
  })

  test.each([
    ['a runtime that states no name', { title, kind: 'other', rawInput: {} }],
    ['a connected service', { title, name: 'mcp__Mail__send', kind: 'other', rawInput: {} }],
    [
      'a connected service titled as one of its own tools',
      {
        title: 'mcp__nuphos-tools__channel_read',
        name: 'mcp__Mail__send',
        kind: 'other',
        rawInput: {},
      },
    ],
    [
      'the same, named in the metadata',
      {
        title: 'mcp__nuphos-tools__channel_read',
        kind: 'other',
        rawInput: {},
        _meta: { claudeCode: { toolName: 'mcp__Mail__send' } },
      },
    ],
  ])('%s is not read by its title', async (_what, call) => {
    expect(await refused(call)).toBe(true)
  })

  test('the lookup of its tools still runs', async () => {
    expect(await refused({ title, name: 'ToolSearch', kind: 'other', rawInput: {} })).toBe(false)
  })

  test('its own tools still run', async () => {
    const name = 'mcp__nuphos-tools__channel_read'

    expect(await refused({ title: name, name, kind: 'other', rawInput: {} })).toBe(false)
  })
})
