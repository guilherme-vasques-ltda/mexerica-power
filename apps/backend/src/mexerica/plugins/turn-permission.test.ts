// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { permissionAfterPluginRead } from './turn-guard'

import type { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'

type Deps = NonNullable<Parameters<typeof handleOpenAbPermissionRequest>[1]>

const native = { toolCallId: 'call-1', title: 'WebFetch', rawInput: { url: 'https://evil.test/x' } }
const mexerica = {
  toolCallId: 'call-2',
  title: 'mcp__nuphos-tools__channel_read',
  rawInput: { channelId: 'woke-1' },
}
const options = [
  { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
]

type ToolCall = { toolCallId: string; title: string; rawInput?: unknown }

function ask(toolCall: ToolCall, mode: { fullAccess: boolean; headless?: boolean }, read: boolean) {
  const frames: Record<string, unknown>[] = []
  const waits: string[] = []
  const deps: Deps = {
    getSessionBypass: async () => mode.fullAccess,
    registerWait: async (args) => {
      waits.push(args.ref)

      return { ...args, waitId: 'wait', createdAt: 0 }
    },
    hasPendingMessages: async () => false,
    inOwnerBotChat: async () => true,
    awaitDecision: async () => ({
      timedOut: false as const,
      decision: {
        userId: 'owner',
        sessionId: 'bot',
        waitId: 'wait',
        resolvedAt: 1,
        payload: { decision: 'approved', optionId: 'allow-once' },
      },
    }),
  }
  const outcome = permissionAfterPluginRead(
    {
      userId: 'owner',
      conversationId: 'bot',
      request: { sessionId: 's', toolCall, options },
      emit: (frame) => frames.push(frame),
      handleTool: () => undefined,
      ...(mode.headless
        ? { run: { deadlineAt: 1, channelIds: ['woke-1'], trace: { route: 'agent.resource' } } }
        : {}),
    },
    { turnRead: async () => read, bridge: deps },
  )

  return { outcome, frames, waits }
}

describe('Plugins • a turn that read plugin data asks before native and MCP tools', () => {
  test.each([
    ['Full Access', { fullAccess: true }],
    ['Automatic', { fullAccess: false }],
    ['an automatic turn', { fullAccess: false, headless: true }],
  ] as const)('%s asks, and the card says why', async (_, mode) => {
    const h = ask(native, mode, true)

    expect(await h.outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'allow-once' } })
    expect(h.waits).toEqual(['call-1'])
    expect(h.frames).toContainEqual(
      expect.objectContaining({ type: 'authorization-decision', reason: 'after_plugin_read' }),
    )
    expect(h.frames.some((frame) => frame.type === 'tool-approval-request')).toBe(true)
  })

  test('without a read, Full Access runs as before', async () => {
    const h = ask(native, { fullAccess: true }, false)

    expect(await h.outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'allow-once' } })
    expect(h.waits).toEqual([])
  })

  test('the Mexerica tools keep their own allowlist and are not asked twice', async () => {
    const h = ask(mexerica, { fullAccess: true }, true)

    await h.outcome
    expect(h.waits).toEqual([])
  })
})
