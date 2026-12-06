import { beforeEach, describe, expect, spyOn, test } from 'bun:test'

import * as observer from '@/lib/claude-code-preview/autonomous-session-observer'
import { useDb } from '@/lib/test/doubles/db'
import { registerBackgroundToolPersistence } from '@/routes/agent/chat-preview-background-tools'

const SPOT = '12.3456789'
const RAW = `failed: {"latitude":-${SPOT},"longitude":98.7}`
const FIXED = 'Background command failed'
const LOCATION = { app: 'location', operation: 'current_location' }

let cards: Record<string, unknown>[] = []
let read: unknown[] = []
let kept: unknown[] = []

/** Each kept card in its own message, as the projection returns it. */
const messages = () => Promise.resolve(cards.map((card) => ({ parts: [card] })))

useDb({
  db: () => ({
    collection: () => ({
      findOne: () => Promise.resolve({ _id: 'conversation' }),
      find: (filter: unknown) => {
        read.push(filter)

        return { toArray: messages }
      },
      updateMany: (_filter: unknown, update: unknown) => {
        kept.push(update)

        return Promise.resolve({ modifiedCount: 1 })
      },
      updateOne: () => Promise.resolve({ modifiedCount: 1 }),
    }),
  }),
})
beforeEach(() => {
  cards = []
  read = []
  kept = []
})

/** The late-result handler the server registers, run on one failure as the runtime reports it. */
async function lateFailure(update: Record<string, unknown>): Promise<string> {
  let persist: Parameters<typeof observer.setClaudeCodeBackgroundToolHandler>[0] | undefined
  const set = spyOn(observer, 'setClaudeCodeBackgroundToolHandler').mockImplementation(
    (handler) => {
      persist = handler
    },
  )

  registerBackgroundToolPersistence()
  set.mockRestore()
  await persist?.({ conversationId: 's', conversationOwnerUserId: 'u', teamId: 't' } as never, {
    kind: 'tool',
    toolCallId: 'toolu_1',
    title: '',
    status: 'failed',
    ...update,
  })
  const write = JSON.stringify(kept)

  expect(kept).toHaveLength(1)
  expect(read).toEqual([{ sessionId: 's', userId: 'u', 'parts.toolCallId': 'toolu_1' }])

  return write
}

const card = (type: string, input?: unknown) => ({
  type,
  toolCallId: 'toolu_1',
  state: 'input-available',
  ...(input === undefined ? {} : { input }),
})

describe('a failure that arrives after the turn keeps its text only on a card that may show it', () => {
  test('on a kept location card, a failure that does not name its tool keeps only that it failed', async () => {
    for (const named of ['tool-device_app', 'tool-mcp__nuphos-tools__device_app']) {
      for (const end of [{ contentText: RAW }, { rawOutput: RAW }]) {
        cards = [card(named, LOCATION)]
        read = []
        kept = []
        const write = await lateFailure(end)

        expect(write).not.toContain(SPOT)
        expect(write).toContain(FIXED)
      }
    }
  })

  test('a card whose call cannot be confirmed keeps only that it failed', async () => {
    for (const unknown of [
      [],
      [card('tool-tool', LOCATION)],
      [card('dynamic-tool', LOCATION)],
      [{ toolCallId: 'toolu_1', input: LOCATION }],
      [card('tool-device_app')],
      [card('tool-device_app', { operation: 'current_location' })],
      [card('tool-device_app', { app: 'calendar' }), card('tool-device_app', LOCATION)],
    ]) {
      cards = unknown
      read = []
      kept = []
      const write = await lateFailure({
        mcpToolId: 'mcp__nuphos-tools__device_app',
        rawInput: { app: 'calendar' },
        contentText: RAW,
      })

      expect(write).not.toContain(SPOT)
      expect(write).toContain(FIXED)
    }
  })

  test('any other tool, and another device app, keep their error as before', async () => {
    for (const [type, input] of [
      ['tool-Bash', { command: 'make' }],
      ['tool-device_app', { app: 'calendar', operation: 'list_events' }],
      ['tool-mcp__nuphos-tools__device_app', { app: 'notes', operation: 'search_notes' }],
    ] as const) {
      cards = [card(type, input)]
      read = []
      kept = []

      expect(await lateFailure({ contentText: 'exit code 2' })).toContain('exit code 2')
    }
    cards = [card('tool-Bash', { command: 'make' })]
    kept = []
    read = []
    expect(await lateFailure({ rawOutput: 'disk full' })).toContain('disk full')
  })
})
