import { describe, expect, spyOn, test } from 'bun:test'

import * as observer from '@/lib/claude-code-preview/autonomous-session-observer'
import { useDb } from '@/lib/test/doubles/db'
import { registerBackgroundToolPersistence } from '@/routes/agent/chat-preview-background-tools'
import { createPreviewToolLog } from '@/routes/agent/chat-preview-tool-log'
import { handlePreviewToolUpdate } from '@/routes/agent/chat-preview-tool-update'

import { shownToolOutput } from './model-only'

const SPOT = '12.3456789'
const ANSWER = {
  content: [{ type: 'text', text: JSON.stringify({ latitude: -12.3456789, longitude: 98.7 }) }],
}

/** A device_app call the person's permission card revealed, as the runtime reports it. */
function revealed(
  input: Record<string, unknown> | null,
  end: Record<string, unknown> = { status: 'completed', rawOutput: ANSWER },
) {
  const frames: Record<string, unknown>[] = []
  const log = createPreviewToolLog()
  const emit = (frame: Record<string, unknown>) => frames.push(frame)
  const update = { kind: 'tool' as const, toolCallId: 'toolu_1', title: 'device_app' }

  handlePreviewToolUpdate(emit, log, {
    ...update,
    mcpToolId: 'mcp__nuphos-tools__device_app',
    status: 'pending',
    ...(input ? { rawInput: input } : {}),
  })
  handlePreviewToolUpdate(emit, log, { ...update, status: 'pending', revealed: true })
  handlePreviewToolUpdate(emit, log, { ...update, ...end } as Parameters<
    typeof handlePreviewToolUpdate
  >[2])

  return { frames, steps: log.list() }
}

describe('the location reaches the model only, never the chat', () => {
  test('a revealed location call streams and keeps no coordinate', () => {
    const { frames, steps } = revealed({ app: 'location', operation: 'current_location' })

    expect(frames.at(-1)).toEqual({
      type: 'tool-output-available',
      toolCallId: 'toolu_1',
      output: null,
    })
    expect(steps).toHaveLength(1)
    expect(JSON.stringify([frames, steps])).not.toContain(SPOT)
  })

  test('a failed location call streams and keeps no coordinate, only that it failed', () => {
    const where = { app: 'location', operation: 'current_location' }
    const text = `failed: ${JSON.stringify(ANSWER)}`

    for (const end of [
      { status: 'failed', contentText: text },
      { status: 'failed', rawOutput: text },
    ]) {
      const { frames, steps } = revealed(where, end)

      expect(frames.at(-1)).toEqual({
        type: 'tool-output-error',
        toolCallId: 'toolu_1',
        errorText: 'device_app failed',
      })
      expect(JSON.stringify([frames, steps])).not.toContain(SPOT)
    }
  })

  test('a device_app call whose app is unknown is held back too', () => {
    const { frames, steps } = revealed(null)

    expect(JSON.stringify([frames, steps])).not.toContain(SPOT)
  })

  test('another app and any other tool keep their output', () => {
    const output = { events: [] }

    expect(shownToolOutput('device_app', { app: 'calendar' }, output)).toBe(output)
    expect(shownToolOutput('memory_get', { app: 'location' }, output)).toBe(output)
    expect(shownToolOutput('device_app', { app: 'location' }, output)).toBeNull()
    expect(shownToolOutput(undefined, undefined, output)).toBe(output)
  })
})

describe('a location call that fails after the turn keeps no coordinate in the chat history', () => {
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

  test('only that it failed is kept, while another app keeps its error', async () => {
    let persist: Parameters<typeof observer.setClaudeCodeBackgroundToolHandler>[0] | undefined
    const set = spyOn(observer, 'setClaudeCodeBackgroundToolHandler').mockImplementation(
      (handler) => {
        persist = handler
      },
    )

    registerBackgroundToolPersistence()
    set.mockRestore()
    const text = `failed: ${JSON.stringify(ANSWER)}`
    const context = { conversationId: 's', conversationOwnerUserId: 'u', teamId: 't' } as never
    const failed = (rawInput: unknown, end: Record<string, unknown>) =>
      persist?.(context, {
        kind: 'tool',
        toolCallId: 'toolu_1',
        title: 'device_app',
        mcpToolId: 'mcp__nuphos-tools__device_app',
        status: 'failed',
        ...(rawInput === undefined ? {} : { rawInput }),
        ...end,
      })

    for (const input of [{ app: 'location', operation: 'current_location' }, undefined])
      for (const end of [{ contentText: text }, { rawOutput: text }]) await failed(input, end)

    expect(kept).toHaveLength(4)
    expect(JSON.stringify(kept)).not.toContain(SPOT)
    expect(JSON.stringify(kept)).toContain('Background command failed')

    await failed({ app: 'calendar', operation: 'list_events' }, { contentText: 'calendar is off' })
    expect(JSON.stringify(kept.at(-1))).toContain('calendar is off')
  })
})
