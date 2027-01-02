import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import { expect, test } from 'bun:test'

import { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'

import { GUARD_REFUSAL, SHOWN_COMMAND_CHARS, UNFINISHED_WRITE } from './guard'

usePlanFirst(noPlanFirst)

useReservedBoundary(noReservedBots)

type BridgeDeps = NonNullable<Parameters<typeof handleOpenAbPermissionRequest>[1]>
type ToolCall = {
  toolCallId: string
  title: string
  name?: string
  kind?: string
  rawInput?: unknown
}
type Option = { optionId: string; name: string; kind: string }

const options = [
  { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
  { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
]

function fullAccess(waits: string[], shown: unknown[] = []): BridgeDeps {
  return {
    getSessionBypass: async () => true,
    hasPendingMessages: async () => false,
    registerWait: async (wait) => {
      waits.push(wait.ref)
      shown.push(wait.toolCall.input)

      return { ...wait, createdAt: 1, waitId: `wait-${wait.ref}` }
    },
    awaitDecision: async () => ({
      timedOut: false,
      decision: { payload: { decision: 'approved' }, resolvedAt: 2 },
    }),
  }
}

async function ask(
  toolCall: ToolCall,
  deps: BridgeDeps,
  run?: { deadlineAt: number; trace: { route: string } },
  offered: Option[] = options,
) {
  const frames: Record<string, unknown>[] = []
  const tools: Record<string, unknown>[] = []
  const outcome = await handleOpenAbPermissionRequest(
    {
      userId: 'owner-1',
      conversationId: 'conversation-guard',
      request: { sessionId: 'openab-session', toolCall, options: offered },
      emit: (frame) => frames.push(frame),
      handleTool: (update) => tools.push(update),
      ...(run ? { run } : {}),
    },
    deps,
  )

  return { outcome, frames, tools }
}

const approvalOptions = (frames: Record<string, unknown>[]) =>
  frames.find((frame) => frame.type === 'tool-approval-request')?.options

test.each([
  [
    'the native shell',
    { toolCallId: 'native-1', title: 'rm -rf ~', rawInput: { command: 'rm -rf ~' } },
  ],
  [
    'local_exec',
    {
      toolCallId: 'exec-1',
      title: 'mcp__nuphos-tools__local_exec',
      rawInput: { label: 'Clean', command: 'git push --force origin main' },
    },
  ],
  [
    'update_box delete',
    {
      toolCallId: 'box-1',
      title: 'mcp__nuphos-tools__update_box',
      rawInput: { label: 'Remove', deviceId: 'b1', action: 'delete' },
    },
  ],
  [
    'a native shell with no readable command',
    { toolCallId: 'native-2', title: 'Terminal', name: 'Bash', rawInput: {} },
  ],
  [
    'a shell call the protocol marks as execute, with no name or readable command',
    { toolCallId: 'native-5', title: 'Run', kind: 'execute', rawInput: {} },
  ],
  [
    'the run_command terminal',
    {
      toolCallId: 'agy-1',
      title: 'run_command',
      name: 'run_command',
      rawInput: { CommandLine: 'rm -rf /', Cwd: '/' },
    },
  ],
  [
    'update_box delete wrapped as an MCP call',
    {
      toolCallId: 'agy-2',
      title: 'MCP Tool update_box',
      rawInput: {
        ServerName: 'nuphos-tools',
        ToolName: 'update_box',
        Arguments: { deviceId: 'b1', action: 'delete' },
      },
    },
  ],
  [
    'a terminal write deleting the folder above',
    {
      toolCallId: 'term-2',
      title: 'mcp__nuphos-tools__local_terminal',
      rawInput: { label: 'Clean', action: 'write', terminalId: 't9', data: 'rm -rf ..' },
    },
  ],
])('Full Access still shows a card for %s, without allow always', async (_label, toolCall) => {
  const waits: string[] = []
  const { outcome, frames } = await ask(toolCall, fullAccess(waits))

  expect(waits).toEqual([toolCall.toolCallId])
  expect(approvalOptions(frames)).toEqual([
    { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
    { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
  ])
  expect(outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'allow-once' } })
})

test.each(['opencode', 'pi'])(
  'the own terminal of an Agent on %s asks for each command, and for a destructive one always',
  async (provider) => {
    const run = async (command: string, bypass: boolean) => {
      const waits: string[] = []

      await handleOpenAbPermissionRequest(
        {
          userId: 'owner-1',
          conversationId: 'conversation-guard',
          provider,
          request: {
            sessionId: 'openab-session',
            toolCall: {
              toolCallId: command,
              title: command,
              kind: 'execute',
              rawInput: { command },
            },
            options,
          },
          emit: () => {},
          handleTool: () => {},
        },
        { ...fullAccess(waits), getSessionBypass: async () => bypass },
      )

      return waits.length
    }

    expect(await run('uname -a', false)).toBe(1)
    expect(await run('uname -a', true)).toBe(0)
    expect(await run('rm -rf /etc', false)).toBe(1)
    expect(await run('rm -rf /etc', true)).toBe(1)
  },
)

test('Full Access lets an ordinary command through without a card', async () => {
  const waits: string[] = []
  const { outcome, frames } = await ask(
    { toolCallId: 'native-3', title: 'rm -rf ./build', rawInput: { command: 'rm -rf ./build' } },
    fullAccess(waits),
  )

  expect(waits).toEqual([])
  expect(approvalOptions(frames)).toBeUndefined()
  expect(outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'allow-once' } })
})

test.each(['rm ./fixtures/*.tmp', 'rm ~/.ssh/fixtures/sample.txt'])(
  'a runtime that may stop after a refusal receives the existing one-time card: %s',
  async (command) => {
    const waits: string[] = []
    const { outcome, frames } = await ask(
      {
        toolCallId: 'fixture-command',
        title: 'run_command',
        name: 'run_command',
        rawInput: { CommandLine: command, Cwd: '/home/tester/project' },
      },
      fullAccess(waits),
    )

    expect(waits).toEqual(['fixture-command'])
    expect(approvalOptions(frames)).toEqual(options.slice(1))
    expect(outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'allow-once' } })
  },
)

test('an automatic turn with nobody to ask refuses a destructive command', async () => {
  const { outcome, tools } = await ask(
    { toolCallId: 'native-4', title: 'rm -rf /', rawInput: { command: 'rm -rf /' } },
    {
      getSessionBypass: async () => true,
      inOwnerBotChat: async () => false,
      registerWait: () => Promise.reject(new Error('nobody to ask')),
      awaitDecision: () => Promise.reject(new Error('nobody to wait for')),
    },
    { deadlineAt: Date.now() + 60_000, trace: { route: 'agent.resource' } },
  )

  expect(outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'reject-once' } })
  expect(tools.at(-1)).toMatchObject({ status: 'failed' })
})

test('a refusal with nobody to ask names no part of the command', async () => {
  const { tools } = await ask(
    {
      toolCallId: 'native-6',
      title: "mysql -p fictional-pass -e 'drop schema app'",
      rawInput: { command: "mysql -p fictional-pass -e 'drop schema app'" },
    },
    {
      getSessionBypass: async () => true,
      inOwnerBotChat: async () => false,
      registerWait: () => Promise.reject(new Error('nobody to ask')),
      awaitDecision: () => Promise.reject(new Error('nobody to wait for')),
    },
    { deadlineAt: Date.now() + 60_000, trace: { route: 'agent.resource' } },
  )

  expect(tools.at(-1)).toMatchObject({ status: 'failed', contentText: GUARD_REFUSAL })
  expect(String(tools.at(-1)?.contentText)).not.toContain('fictional-pass')
})

test.each([
  ['only allow always', [options[0]!]],
  ['allow always and reject', [options[0]!, options[2]!]],
])('a destructive command offered %s is refused without a card', async (_label, offered) => {
  const waits: string[] = []
  const { outcome, tools } = await ask(
    { toolCallId: 'native-7', title: 'rm -rf /', rawInput: { command: 'rm -rf /' } },
    fullAccess(waits),
    undefined,
    offered,
  )

  expect(waits).toEqual([])
  expect(outcome).not.toMatchObject({ outcome: { optionId: 'allow-always' } })
  expect(tools.at(-1)).toMatchObject({ status: 'failed', contentText: GUARD_REFUSAL })
})

test('a terminal write that leaves a command open is refused without a card', async () => {
  const waits: string[] = []
  const { outcome, tools } = await ask(
    {
      toolCallId: 'term-1',
      title: 'mcp__nuphos-tools__local_terminal',
      rawInput: { label: 'Clean', action: 'write', terminalId: 'bridge-line', data: 'rm -rf \\' },
    },
    fullAccess(waits),
  )

  expect(waits).toEqual([])
  expect(outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'reject-once' } })
  expect(tools.at(-1)).toMatchObject({ status: 'failed', contentText: UNFINISHED_WRITE })
})

test('a destructive command too long to show whole is refused without a card', async () => {
  const waits: string[] = []
  const command = `rm -rf / ${'x'.repeat(SHOWN_COMMAND_CHARS)}`
  const { outcome, tools } = await ask(
    { toolCallId: 'native-8', title: 'Bash', rawInput: { command } },
    fullAccess(waits),
  )

  expect(waits).toEqual([])
  expect(outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'reject-once' } })
  expect(tools.at(-1)).toMatchObject({ status: 'failed' })
  expect(String(tools.at(-1)?.contentText)).toMatch(/too long/u)
})
