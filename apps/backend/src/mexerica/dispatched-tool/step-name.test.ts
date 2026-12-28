import { describe, expect, test } from 'bun:test'

import { parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { createPreviewToolLog } from '@/routes/agent/chat-preview-tool-log'
import { handlePreviewToolUpdate } from '@/routes/agent/chat-preview-tool-update'

type Payload = Record<string, unknown>

const OUTPUT = 'a.txt'

function run(updates: Payload[]) {
  const log = createPreviewToolLog()
  const frames: Payload[] = []

  for (const [index, payload] of updates.entries()) {
    const sessionUpdate = index === 0 ? 'tool_call' : 'tool_call_update'
    const update = parseToolUpdate('call', { sessionUpdate, ...payload })

    if (update.kind === 'tool') handlePreviewToolUpdate((frame) => frames.push(frame), log, update)
  }
  const inputs = frames.filter(({ type }) => type === 'tool-input-available')

  return {
    shown: inputs.at(-1)?.toolName,
    answered: frames.some(({ output }) => JSON.stringify(output)?.includes(OUTPUT)),
    kept: log.list()[0],
  }
}

/** The updates OpenCode 1.18.35 sends for a shell call that ends well. */
const shell = (description: string, runningTitle: string): Payload[] => [
  { title: 'bash', kind: 'execute', status: 'pending', rawInput: {} },
  {
    title: runningTitle,
    kind: 'execute',
    status: 'in_progress',
    rawInput: { command: 'ls', description },
  },
  { title: description, status: 'completed', content: [], rawOutput: { output: OUTPUT } },
]

describe('the name of a step', () => {
  test.each([
    'mcp__nuphos-tools__channel_read',
    'mcp__nuphos-tools__nuphos_tool',
    'mcp__nuphos-tools__device_app',
    'mcp__linear__create_issue',
    'nuphos-tools_channel_read',
  ])('a command described as %s stays a command', (description) => {
    for (const title of ['bash', 'ls']) {
      const { shown, answered, kept } = run(shell(description, title))

      expect({ shown, answered }).toEqual({ shown: title, answered: true })
      expect(kept).toMatchObject({
        toolName: title,
        input: { command: 'ls', description },
        output: { output: OUTPUT },
      })
    }
  })

  test('a command titled with itself ends with the title it was running with', () => {
    const command = 'mcp__nuphos-tools__channel_read --help'
    const [first, running, last] = shell('Show the help', command)
    const { shown, kept } = run([
      { ...first },
      { ...running, rawInput: { command } },
      { ...last, title: command },
    ])

    // The running title is the command in the short form the chat gives such names.
    const title = 'nuphos-tools: channel_read --help'

    expect(shown).toBe(title)
    expect(kept).toMatchObject({ toolName: title, input: { command } })
  })

  test('a command still takes its description as the title', () => {
    expect(run(shell('List the files', 'ls'))).toMatchObject({
      shown: 'List the files',
      kept: { toolName: 'List the files' },
    })
  })

  test('an OpenCode call to one of our tools keeps its name', () => {
    const title = 'nuphos-tools_channel_read'
    const rawInput = { channelId: 'c1' }

    for (const last of [{}, { title }, { title: 'Read the channel' }])
      expect(
        run([
          { title, kind: 'other', status: 'pending', rawInput: {} },
          { title, kind: 'other', status: 'in_progress', rawInput },
          { ...last, status: 'completed', rawOutput: { output: OUTPUT } },
        ]).kept,
      ).toMatchObject({ toolName: 'channel_read', input: rawInput })
  })

  test('a call named together with its input, or by the runtime itself, takes that name', () => {
    const title = 'mcp__nuphos-tools__channel_read'
    const first = { title: 'use_tool', status: 'pending', rawInput: {} }

    for (const named of [
      { rawInput: { channelId: 'c1' } },
      { _meta: { claudeCode: { toolName: title } } },
    ])
      expect(run([first, { title, status: 'completed', ...named }]).kept?.toolName).toBe(
        'channel_read',
      )
  })
})
