import { expect, spyOn, test } from 'bun:test'

import * as observer from '@/lib/claude-code-preview/autonomous-session-observer'
import { parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { useDb } from '@/lib/test/doubles/db'
import { registerBackgroundToolPersistence } from '@/routes/agent/chat-preview-background-tools'

const kept: unknown[] = []

useDb({
  db: () => ({
    collection: () => ({
      findOne: () => Promise.resolve({ _id: 'conversation' }),
      updateMany: (_filter: unknown, update: unknown) => {
        kept.push(update)

        return Promise.resolve({ modifiedCount: 1 })
      },
      updateOne: () => Promise.resolve({ modifiedCount: 1 }),
    }),
  }),
})

const answer = [
  {
    type: 'text',
    text: JSON.stringify({ injectionSignalsDetected: true, outsideSignals: ['override'] }),
  },
]

test.each<[string, Record<string, unknown>]>([
  [
    'Claude Code',
    {
      status: 'completed',
      rawOutput: answer,
      _meta: { claudeCode: { toolName: 'mcp__nuphos-tools__web_fetch' } },
    },
  ],
  [
    'Codex',
    {
      status: 'completed',
      rawInput: { server: 'nuphos-tools', tool: 'web_fetch', arguments: {} },
      rawOutput: { result: { content: answer }, error: null },
    },
  ],
])('our own search finishing after the reply still keeps its reasons: %s', async (_name, end) => {
  let persist: Parameters<typeof observer.setClaudeCodeBackgroundToolHandler>[0] | undefined
  const set = spyOn(observer, 'setClaudeCodeBackgroundToolHandler').mockImplementation(
    (handler) => {
      persist = handler
    },
  )

  registerBackgroundToolPersistence()
  set.mockRestore()
  kept.length = 0
  const update = parseToolUpdate('call', end)

  if (update.kind !== 'tool') throw new Error('expected a tool update')
  await persist?.(
    { conversationId: 's', conversationOwnerUserId: 'u', teamId: 't' } as never,
    update,
  )

  expect(kept).toEqual([
    {
      $set: expect.objectContaining({
        'parts.$[tool].state': 'output-available',
        'parts.$[tool].outsideSignals': ['override'],
      }) as unknown,
    },
  ])
})
