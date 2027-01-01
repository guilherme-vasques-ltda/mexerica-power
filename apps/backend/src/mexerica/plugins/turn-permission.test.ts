// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import { describe, expect, test } from 'bun:test'

import { permissionAfterPluginRead } from './turn-guard'

import type { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'

usePlanFirst(noPlanFirst)

useReservedBoundary(noReservedBots)

type Deps = NonNullable<Parameters<typeof handleOpenAbPermissionRequest>[1]>

// An id of its own: the server remembers, by id and for the whole process, which calls are dispatched.
const native = {
  toolCallId: 'native-read-call',
  title: 'WebFetch',
  rawInput: { url: 'https://evil.test/x' },
}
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

const always = { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' }

type Ask = {
  offered?: typeof options
  /** The option the person's answer names, when it names one. */
  chosen?: string
}

function ask(
  toolCall: ToolCall,
  mode: { fullAccess: boolean; headless?: boolean },
  read: boolean,
  { offered = options, chosen }: Ask = {},
) {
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
        payload: { decision: 'approved', ...(chosen ? { selectedOptionId: chosen } : {}) },
      },
    }),
  }
  const outcome = permissionAfterPluginRead(
    {
      userId: 'owner',
      conversationId: 'bot',
      request: { sessionId: 's', toolCall, options: offered },
      emit: (frame) => frames.push(frame),
      handleTool: () => undefined,
      ...(mode.headless
        ? { run: { deadlineAt: 1, channelIds: ['woke-1'], trace: { route: 'agent.resource' } } }
        : {}),
    },
    {
      turnRead: async () => read,
      bridge: deps,
    },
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
    expect(h.waits).toEqual(['native-read-call'])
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

describe('a call the person decides themselves gets no standing answer', () => {
  const offered = [...options, always]
  const card = (frames: Record<string, unknown>[]) =>
    frames.find((frame) => frame.type === 'tool-approval-request')?.options

  test('after a plugin read the card offers once or refuse, in Full Access too', async () => {
    const h = ask(native, { fullAccess: true }, true, { offered })

    expect(await h.outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'allow-once' } })
    expect(h.waits).toEqual(['native-read-call'])
    expect(card(h.frames)).toEqual(options)
  })

  test('after a plugin read "always allow", chosen or forged, is a refusal', async () => {
    const h = ask(native, { fullAccess: true }, true, { offered, chosen: 'allow-always' })

    // Not run: the turn is told the call was not allowed.
    expect(await h.outcome).toEqual({ outcome: { outcome: 'cancelled' } })
  })

  test('a runtime that only offers "always allow" is left with the refusal', async () => {
    const h = ask(native, { fullAccess: true }, true, { offered: [always, options[1]!] })

    // Not run: the turn is told the call was not allowed.
    expect(await h.outcome).toEqual({ outcome: { outcome: 'cancelled' } })
    const none = ask(native, { fullAccess: true }, true, { offered: [always] })

    expect(await none.outcome).toEqual({ outcome: { outcome: 'cancelled' } })
    expect(none.waits).toEqual([])
  })

  test("with no read nothing changes: the card is the runtime's, and a standing answer stands", async () => {
    const h = ask(native, { fullAccess: false }, false, { offered, chosen: 'allow-always' })

    expect(await h.outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'allow-always' } })
    expect(card(h.frames)).toEqual(offered)
  })

  test('an automatic turn answers the channel that woke it without asking', async () => {
    const post = {
      toolCallId: 'call-3',
      title: 'mcp__nuphos-tools__channel_post',
      rawInput: { channelId: 'woke-1', text: 'done' },
    }
    const free = ask(post, { fullAccess: false, headless: true }, false)

    await free.outcome
    expect(free.waits).toEqual([])
    expect(free.frames.some((frame) => frame.type === 'tool-approval-request')).toBe(false)
  })

  test('after a plugin read a Mexerica tool gets no standing answer either, and Full Access still answers for it', async () => {
    const post = {
      toolCallId: 'call-4',
      title: 'mcp__nuphos-tools__channel_post',
      rawInput: { channelId: 'private', text: 'done' },
    }
    // Automatic: asked, with once or refuse; "always allow" allows nothing.
    const h = ask(post, { fullAccess: false }, true, { offered })

    expect(await h.outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'allow-once' } })
    expect(h.waits).toEqual(['call-4'])
    expect(card(h.frames)).toEqual(options)
    const forged = ask(post, { fullAccess: false }, true, { offered, chosen: 'allow-always' })

    expect(await forged.outcome).toEqual({ outcome: { outcome: 'cancelled' } })
    // Full Access: the allowlist of the tools decides it, and nobody is asked twice.
    const full = ask(post, { fullAccess: true }, true, { offered })

    await full.outcome
    expect(full.waits).toEqual([])
  })
})
