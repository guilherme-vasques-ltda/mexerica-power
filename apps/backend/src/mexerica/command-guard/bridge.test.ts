import { expect, test } from 'bun:test'

import { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'

type BridgeDeps = NonNullable<Parameters<typeof handleOpenAbPermissionRequest>[1]>
type ToolCall = { toolCallId: string; title: string; name?: string; rawInput?: unknown }

const options = [
  { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
  { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
]

function fullAccess(waits: string[]): BridgeDeps {
  return {
    getSessionBypass: async () => true,
    hasPendingMessages: async () => false,
    registerWait: async (wait) => {
      waits.push(wait.ref)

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
) {
  const frames: Record<string, unknown>[] = []
  const tools: Record<string, unknown>[] = []
  const outcome = await handleOpenAbPermissionRequest(
    {
      userId: 'owner-1',
      conversationId: 'conversation-guard',
      request: { sessionId: 'openab-session', toolCall, options },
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
