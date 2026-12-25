import { expect, test } from 'bun:test'

import { parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { createPreviewToolLog } from '@/routes/agent/chat-preview-tool-log'
import { handlePreviewToolUpdate } from '@/routes/agent/chat-preview-tool-update'

import { withoutBotInstructionsFrame } from './self-change-privacy'

const before = 'Earlier private brief.'
const after = 'New private brief.'
const tools = [
  {
    tool: 'mexerica_settings_propose',
    input: { setting: 'bot.instructions', value: after },
    result: { proposalId: 'p', setting: 'bot.instructions', before, after },
  },
  {
    tool: 'mexerica_settings_read',
    input: { setting: 'bot.instructions' },
    result: { settings: [{ id: 'bot.instructions', change: 'propose', current: before }] },
  },
  {
    tool: 'update_self',
    input: { instructions: after },
    result: { updated: ['instructions'], changes: { instructions: { from: before, to: after } } },
  },
]
const wrapped = (tool: string, input: object) => ({
  server: 'nuphos-tools',
  tool,
  arguments: input,
})

// How each runtime names a call, and the shape it hands the result back in.
const runtimes: Record<
  string,
  (tool: string, input: object, content: { text: string }[]) => Record<string, unknown>[]
> = {
  Claude: (tool, rawInput, content) => [
    { title: `mcp__nuphos-tools__${tool}`, rawInput },
    { rawOutput: content },
  ],
  Grok: (tool, input, content) => [
    { title: `_${tool}`, rawInput: { tool_name: `nuphos-tools__${tool}`, tool_input: input } },
    { rawOutput: { content } },
  ],
  Antigravity: (tool, input, content) => [
    { title: 'Run mcp_nuphos-tools_nuphos_tool', rawInput: { tool, arguments: input } },
    { rawOutput: { content } },
  ],
  Codex: (tool, input, content) => [
    { title: `mcp.nuphos-tools.${tool}`, rawInput: wrapped(tool, input) },
    { rawInput: wrapped(tool, input), rawOutput: { result: { content }, error: null } },
  ],
  OpenCode: (tool, rawInput, content) => [
    { title: `nuphos-tools_${tool}`, rawInput },
    { title: `nuphos-tools_${tool}`, rawInput, rawOutput: { output: content[0]?.text } },
  ],
}

// An approval continues the turn in a new run, which never saw the call its result answers.
test.each(Object.entries(runtimes))(
  'after an approval, a %s result reaches the new run without the instructions',
  (_name, runtime) => {
    for (const { tool, input, result } of tools) {
      const frames: Record<string, unknown>[] = []
      const log = createPreviewToolLog()
      const [asked, answered] = runtime(tool, input, [
        { type: 'text', text: JSON.stringify(result) } as { text: string },
      ])
      const handle = (payload: Record<string, unknown>, revealed = false) => {
        const update = parseToolUpdate('a', payload)

        if (update.kind === 'tool')
          handlePreviewToolUpdate((frame) => frames.push(frame), log, {
            ...update,
            ...(revealed ? { revealed: true as const } : {}),
          })
      }

      handle({ status: 'pending', ...asked })
      handle({ status: 'pending', ...asked }, true)
      frames.length = 0
      handle({ status: 'completed', ...answered })
      const newRun = {}
      const live = frames
        .map((frame) => withoutBotInstructionsFrame(newRun, `data: ${JSON.stringify(frame)}\n\n`))
        .join('')

      expect(live).toContain('tool-output-available')
      expect(live).not.toContain('private brief')
      expect(JSON.stringify(log.list())).toContain(tool)
    }
  },
)
