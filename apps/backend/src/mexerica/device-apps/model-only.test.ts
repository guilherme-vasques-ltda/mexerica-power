import { describe, expect, test } from 'bun:test'

import { parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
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

  test('a revealed health call, answered or failed, streams and keeps no number', () => {
    const asked = { app: 'health', operation: 'daily_summary' }
    const answer = { content: [{ type: 'text', text: '{"steps":98431}' }] }

    for (const end of [
      { status: 'completed', rawOutput: answer },
      { status: 'failed', contentText: JSON.stringify(answer) },
    ]) {
      const { frames, steps } = revealed(asked, end)

      expect(steps).toHaveLength(1)
      expect(JSON.stringify([frames, steps])).not.toContain('98431')
    }
  })

  // Grok wraps every call in its own `use_tool`, and the dispatcher once more.
  const sealed = [
    [{ app: 'location', operation: 'current_location' }, '{"latitude":-12.3456789}', SPOT],
    [
      { app: 'health', operation: 'daily_summary', arguments: { kinds: ['steps'] } },
      '{"steps":98431}',
      '98431',
    ],
  ] as const
  const wrapped = sealed.flatMap(([asked, text, secret]) => [
    {
      from: `${asked.app} from Grok`,
      name: 'nuphos-tools__device_app',
      input: asked,
      text,
      secret,
    },
    {
      from: `${asked.app} from Grok through the dispatcher`,
      name: 'nuphos-tools__nuphos_tool',
      input: { tool: 'device_app', arguments: asked },
      text,
      secret,
    },
  ])

  test.each(wrapped)('a wrapped call keeps no reading: $from', ({ name, input, text, secret }) => {
    const rawInput = { tool_name: name, tool_input: input }

    for (const end of [
      { status: 'completed', rawOutput: { content: [{ type: 'text', text }] } },
      { status: 'completed', content: [{ type: 'content', content: { type: 'text', text } }] },
      { status: 'failed', rawOutput: text },
    ]) {
      const frames: Record<string, unknown>[] = []
      const log = createPreviewToolLog()
      const updates = [
        { sessionUpdate: 'tool_call', title: 'use_tool', rawInput },
        { title: name, kind: 'other', rawInput: { variant: 'UseTool', ...rawInput } },
        end,
      ]

      for (const update of updates) {
        const parsed = parseToolUpdate('call-1', { sessionUpdate: 'tool_call_update', ...update })

        handlePreviewToolUpdate(
          (frame) => frames.push(frame),
          log,
          parsed as Parameters<typeof handlePreviewToolUpdate>[2],
        )
      }

      expect(log.list()).toHaveLength(1)
      expect(JSON.stringify([frames, log.list()])).not.toContain(secret)
    }
  })

  test('a wrapped call to another app or tool keeps its output, and an unnamed one does not', () => {
    const output = { events: [] }
    const grok = (tool: string, input: unknown) =>
      shownToolOutput(`_${tool}`, { tool_name: `nuphos-tools__${tool}`, tool_input: input }, output)

    expect(grok('device_app', { app: 'calendar' })).toBe(output)
    expect(grok('memory_get', { app: 'location' })).toBe(output)
    expect(grok('memory_get', { app: 'health' })).toBe(output)
    expect(grok('nuphos_tool', { tool: 'memory_get', arguments: {} })).toBe(output)
    expect(grok('device_app', {})).toBeNull()
    expect(grok('device_app', { app: 'location', tool_input: { app: 'calendar' } })).toBeNull()
    expect(shownToolOutput('nuphos_tool', undefined, output)).toBeNull()
  })

  test('a stray field does not decide what is shown, and a tool search stays visible', () => {
    const output = { events: [] }
    const call = { tool: 'device_app', arguments: { app: 'location' } }
    const shown = (input: unknown) => shownToolOutput('_nuphos_tool', input, output)

    for (const stray of [{ tool_name: 'memory_get' }, { tool_input: { app: 'calendar' } }]) {
      expect(shown({ ...call, ...stray })).toBeNull()
      expect(
        shown({ tool_name: 'nuphos-tools__nuphos_tool', tool_input: { ...call, ...stray } }),
      ).toBeNull()
    }
    expect(shown({ ...call, query: 'device' })).toBeNull()
    expect(shown({ query: 'device' })).toBe(output)
    expect(shown({ tool_name: 'nuphos-tools__nuphos_tool', tool_input: { query: 'device' } })).toBe(
      output,
    )
  })

  test('another app and any other tool keep their output', () => {
    const output = { events: [] }

    expect(shownToolOutput('device_app', { app: 'calendar' }, output)).toBe(output)
    expect(shownToolOutput('memory_get', { app: 'location' }, output)).toBe(output)
    expect(shownToolOutput('device_app', { app: 'location' }, output)).toBeNull()
    expect(shownToolOutput(undefined, undefined, output)).toBe(output)
  })
})
