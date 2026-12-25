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

  test('its own tools still run', async () => {
    const name = 'mcp__nuphos-tools__channel_read'

    expect(await refused({ title: name, name, kind: 'other', rawInput: {} })).toBe(false)
  })
})
