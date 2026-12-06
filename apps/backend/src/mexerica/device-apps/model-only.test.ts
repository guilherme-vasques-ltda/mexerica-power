import { describe, expect, test } from 'bun:test'

import { createPreviewToolLog } from '@/routes/agent/chat-preview-tool-log'
import { handlePreviewToolUpdate } from '@/routes/agent/chat-preview-tool-update'

import { shownToolOutput } from './model-only'

const SPOT = '12.3456789'
const ANSWER = {
  content: [{ type: 'text', text: JSON.stringify({ latitude: -12.3456789, longitude: 98.7 }) }],
}

/** A device_app call the person's permission card revealed, as the runtime reports it. */
function revealed(input: Record<string, unknown> | null) {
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
  handlePreviewToolUpdate(emit, log, { ...update, status: 'completed', rawOutput: ANSWER })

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
