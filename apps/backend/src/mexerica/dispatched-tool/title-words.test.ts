import { describe, expect, test } from 'bun:test'

import { parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import { permissionAfterPluginRead } from '@/mexerica/plugins/turn-guard'
import { createPreviewToolLog } from '@/routes/agent/chat-preview-tool-log'
import { handlePreviewToolUpdate } from '@/routes/agent/chat-preview-tool-update'

import type { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'
import type { UnattendedRun } from '@/lib/claude-code-preview/unattended-permission'

usePlanFirst(noPlanFirst)

useReservedBoundary(noReservedBots)

type Payload = Record<string, unknown>
type Call = { updates: Payload[]; permission: Payload }

const ID = 'titled-call'
const TITLES = [
  'mcp__nuphos-tools__channel_read',
  'mcp__nuphos-tools__local_exec',
  'nuphos-tools_channel_read',
  'Run mcp_nuphos-tools_nuphos_tool',
]
const options = [
  { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
]

// Each call as its adapter sends it (claude-agent-acp 0.74.0, codex-acp 1.1.4, OpenCode 1.18,
// Grok 1.0.46).
function claude(toolName: string, kind: string, titles: [string, string], rawInput: Payload): Call {
  const [title, asked] = titles

  return {
    updates: [{ title, kind, status: 'pending', rawInput, _meta: { claudeCode: { toolName } } }],
    permission: { title: asked, name: toolName, kind, rawInput },
  }
}

function opencode(title: string, kind: string, rawInput: Payload): Call {
  const call = { title, kind, rawInput }

  return { updates: [{ ...call, status: 'in_progress' }], permission: call }
}

function grok(title: string, kind: string, name: string, rawInput: Payload, sent: Payload): Call {
  const call = { title, kind, rawInput: sent }

  return { updates: [{ title: name, rawInput }, call], permission: call }
}

function grokTool(tool: string, input: Payload): Call {
  const title = `nuphos-tools__${tool}`
  const rawInput = { tool_name: title, tool_input: input }

  return grok(title, 'other', 'use_tool', rawInput, { variant: 'UseTool', ...rawInput })
}

const shells: Record<string, (command: string, text: string) => Call> = {
  'Claude Code Bash': (command, description) =>
    claude('Bash', 'execute', [command, description], { command, description }),
  'Claude Code PowerShell': (command, description) =>
    claude('PowerShell', 'other', ['PowerShell', description], { command, description }),
  Codex: (command) => {
    const rawInput = { command, cwd: '/work' }

    return {
      updates: [{ title: command, kind: 'execute', status: 'in_progress', rawInput }],
      permission: { title: 'OpenAB tool request', kind: 'execute', rawInput },
    }
  },
  OpenCode: (command, description) => opencode(command, 'execute', { command, description }),
  Grok: (command, description) => {
    const rawInput = { command, description }
    const sent = { variant: 'Bash', ...rawInput, is_background: false }

    return grok(`Execute \`${command}\``, 'execute', 'run_terminal_command', rawInput, sent)
  },
}
const others: Record<string, (text: string) => Call> = {
  'Claude Code Agent': (description) =>
    claude('Agent', 'think', [description, description], { description, prompt: 'Say hello' }),
  'Claude Code Task': (description) =>
    claude('Task', 'think', [description, description], { description, prompt: 'Say hello' }),
  'Codex permissions': (reason) => ({
    updates: [],
    permission: { title: reason, kind: 'other', rawInput: { reason, permissions: {} } },
  }),
  'OpenCode task': (description) =>
    opencode(description, 'think', { description, prompt: 'Say hello' }),
  'OpenCode folder outside the project': (description) =>
    opencode(description, 'other', { description, parentDir: '/other' }),
  'OpenCode search': (query) => opencode(query, 'other', { query }),
  'OpenCode file': (name) => opencode(name, 'read', { filePath: `/work/${name}` }),
  'Grok sub-agent': (description) => {
    const rawInput = { prompt: 'Say hello', description }
    const sent = { variant: 'Task', ...rawInput, run_in_background: false, task_id: null }

    return grok(description, 'other', 'spawn_subagent', rawInput, sent)
  },
}

/** The same call with the fields Grok adds to an MCP call, written by the agent instead. */
function posing({ updates, permission }: Call): Call {
  const pose = (payload: Payload) => ({
    ...payload,
    rawInput: {
      ...(payload.rawInput as Payload),
      variant: 'UseTool',
      tool_name: payload.title,
      tool_input: {},
    },
  })

  return { updates: updates.map(pose), permission: pose(permission) }
}

async function asks(
  { updates, permission }: Call,
  {
    fullAccess = true,
    read = false,
    run,
  }: { fullAccess?: boolean; read?: boolean; run?: UnattendedRun } = {},
) {
  const log = createPreviewToolLog()
  let asked = false

  for (const payload of updates) {
    const update = parseToolUpdate(ID, { sessionUpdate: 'tool_call', ...payload })

    if (update.kind === 'tool') handlePreviewToolUpdate(() => {}, log, update)
  }
  const outcome = await permissionAfterPluginRead(
    {
      userId: 'owner',
      conversationId: 'conversation',
      request: {
        sessionId: 'session',
        toolCall: { toolCallId: ID, ...permission } as never,
        options,
      },
      knownTool: log.states.get(ID),
      emit: () => {},
      handleTool: () => {},
      ...(run ? { run } : {}),
    },
    {
      turnRead: async () => read,
      bridge: {
        getSessionBypass: async () => fullAccess,
        hasPendingMessages: async () => false,
        registerWait: async (wait) => {
          asked = true

          return { ...wait, waitId: 'wait', createdAt: 0 }
        },
        awaitDecision: async () => ({ timedOut: true, reason: 'timeout' }),
      } satisfies Parameters<typeof handleOpenAbPermissionRequest>[1],
    },
  )

  return { asked, allowed: JSON.stringify(outcome).includes('"once"') }
}

const ASKED = { asked: true, allowed: false }
const RAN = { asked: false, allowed: true }

describe('a call is identified by its tool, not by its title', () => {
  for (const [runtime, shell] of Object.entries(shells))
    for (const text of TITLES) {
      test(`${runtime}, titled ${text}: an ordinary command`, async () => {
        const call = shell(`${text} --version`, text)

        expect(await asks(call, { read: true })).toEqual(ASKED)
        expect(await asks(call)).toEqual(RAN)
        expect(await asks(call, { fullAccess: false })).toEqual(ASKED)
      })
      // Only classified, never run.
      test(`${runtime}, titled ${text}: a command that always asks`, async () => {
        const call = shell(`${text}; rm -rf ~`, text)

        expect(await asks(call)).toEqual(ASKED)
        expect(await asks(call, { read: true })).toEqual(ASKED)
      })
    }
  for (const [name, other] of Object.entries(others))
    test.each(TITLES)(`${name}, titled %s`, async (text) => {
      expect(await asks(other(text), { read: true })).toEqual(ASKED)
      expect(await asks(other(text))).toEqual(RAN)
      expect(await asks(other(text), { fullAccess: false })).toEqual(ASKED)
    })
})

describe("Grok's fields for an MCP call do not hide a title written by the agent", () => {
  for (const text of [...TITLES, 'nuphos-tools__local_exec']) {
    test.each(Object.entries(shells))(`%s, titled ${text}`, async (_runtime, shell) => {
      expect(await asks(posing(shell(text, text)), { read: true })).toEqual(ASKED)
      // Only classified, never run.
      expect(await asks(posing(shell(`${text}; rm -rf ~`, text)))).toEqual(ASKED)
    })
    test.each(Object.entries(others))(`%s, titled ${text}`, async (_name, other) => {
      expect(await asks(posing(other(text)), { read: true })).toEqual(ASKED)
    })
  }
})

test('an automatic turn reads the tool the same way', async () => {
  const id = 'mcp__nuphos-tools__automation_no_news'
  const automatic = { fullAccess: false, run: { deadlineAt: Date.now() + 60_000 } }

  expect(await asks(claude(id, 'other', [id, id], {}), automatic)).toEqual(RAN)
  for (const shell of [shells['Claude Code Bash']!, shells.OpenCode!])
    expect(await asks(shell(id, id), automatic)).toEqual(ASKED)
})

describe('a Mexerica tool keeps its own rules', () => {
  const tool = 'local_exec'
  const args = { label: 'List', command: 'ls', description: 'List files' }
  const id = `mcp__nuphos-tools__${tool}`
  const wrapped = { server: 'nuphos-tools', tool, arguments: args }
  const calls: Record<string, Call> = {
    'Claude Code': claude(id, 'other', [id, id], args),
    Codex: {
      updates: [{ title: `mcp.nuphos-tools.${tool}`, kind: 'execute', rawInput: wrapped }],
      permission: { title: 'OpenAB tool request', kind: 'execute' },
    },
    OpenCode: {
      updates: [
        { title: `nuphos-tools_${tool}`, kind: 'other', rawInput: {} },
        { title: `nuphos-tools_${tool}`, kind: 'other', rawInput: args },
      ],
      permission: { title: `nuphos-tools_${tool}`, kind: 'other', rawInput: {} },
    },
    Grok: grokTool(tool, args),
    'Grok through the dispatcher': grokTool('nuphos_tool', { tool, arguments: args }),
    Antigravity: {
      updates: [],
      permission: {
        title: 'Run mcp_nuphos-tools_nuphos_tool',
        kind: 'execute',
        rawInput: { tool, arguments: args },
      },
    },
  }

  test.each(Object.entries(calls))('%s', async (_runtime, call) => {
    expect(await asks(call, { read: true })).toEqual(RAN)
    expect(await asks(call)).toEqual(RAN)
    expect(await asks(call, { fullAccess: false })).toEqual(ASKED)
  })
})
