// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { describe, expect, test } from 'bun:test'

import { permissionAfterPluginRead } from './turn-guard'

import type { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'

useReservedBoundary(noReservedBots)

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

const always = { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' }

type Ask = {
  /** The conversation is held as started from a live call; a function stands for the read of it. */
  held?: boolean | (() => Promise<boolean>)
  offered?: typeof options
  /** The option the person's answer names, when it names one. */
  chosen?: string
}

function ask(
  toolCall: ToolCall,
  mode: { fullAccess: boolean; headless?: boolean },
  read: boolean,
  { held = false, offered = options, chosen }: Ask = {},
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
      held: typeof held === 'function' ? held : async () => held,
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

describe('a call the person decides themselves gets no standing answer', () => {
  const offered = [...options, always]
  const card = (frames: Record<string, unknown>[]) =>
    frames.find((frame) => frame.type === 'tool-approval-request')?.options

  test.each([
    ['after a plugin read', true, false],
    ['in a conversation held as started from a live call', false, true],
    ['in a conversation that cannot be told to be held or not', false, 'unreadable'],
  ] as const)('%s: the card offers once or refuse, in Full Access too', async (_, read, held) => {
    const h = ask(native, { fullAccess: true }, read, {
      held: held === 'unreadable' ? () => Promise.reject(new Error('unavailable')) : held,
      offered,
    })

    expect(await h.outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'allow-once' } })
    expect(h.waits).toEqual(['call-1'])
    expect(card(h.frames)).toEqual(options)
  })

  test.each([
    ['after a plugin read', true, false],
    ['in a held conversation', false, true],
  ] as const)('%s: "always allow", chosen or forged, is a refusal', async (_, read, held) => {
    const h = ask(native, { fullAccess: true }, read, { held, offered, chosen: 'allow-always' })

    // Not run: the turn is told the call was not allowed.
    expect(await h.outcome).toEqual({ outcome: { outcome: 'cancelled' } })
  })

  test('a runtime that only offers "always allow" is left with the refusal', async () => {
    const h = ask(native, { fullAccess: true }, false, {
      held: true,
      offered: [always, options[1]!],
    })

    // Not run: the turn is told the call was not allowed.
    expect(await h.outcome).toEqual({ outcome: { outcome: 'cancelled' } })
    const none = ask(native, { fullAccess: true }, false, { held: true, offered: [always] })

    expect(await none.outcome).toEqual({ outcome: { outcome: 'cancelled' } })
    expect(none.waits).toEqual([])
  })

  test('a held conversation asks for the Mexerica tools too', async () => {
    const h = ask(mexerica, { fullAccess: true }, false, { held: true, offered })

    await h.outcome
    expect(h.waits).toEqual(['call-2'])
    expect(card(h.frames)).toEqual(options)
  })

  test("with no read and no hold nothing changes: the card is the runtime's, and a standing answer stands", async () => {
    const h = ask(native, { fullAccess: false }, false, { offered, chosen: 'allow-always' })

    expect(await h.outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'allow-always' } })
    expect(card(h.frames)).toEqual(offered)
  })

  test('a held conversation is never the automatic turn that may answer where it was called', async () => {
    const post = {
      toolCallId: 'call-3',
      title: 'mcp__nuphos-tools__channel_post',
      rawInput: { channelId: 'woke-1', text: 'done' },
    }
    const woken = { fullAccess: false, headless: true }
    // Not held: the channel that woke the turn is answered without asking, as before.
    const free = ask(post, woken, false)

    await free.outcome
    expect(free.waits).toEqual([])
    expect(free.frames.some((frame) => frame.type === 'tool-approval-request')).toBe(false)
    // Held: the same call is asked, with once or refuse.
    const h = ask(post, woken, false, { held: true, offered })

    expect(await h.outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'allow-once' } })
    expect(h.waits).toEqual(['call-3'])
    expect(card(h.frames)).toEqual(options)
    // And a call with a deadline and no channel, as a turn started from a call has.
    const said = ask(native, { fullAccess: true, headless: true }, false, { held: true, offered })

    await said.outcome
    expect(said.waits).toEqual(['call-1'])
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
