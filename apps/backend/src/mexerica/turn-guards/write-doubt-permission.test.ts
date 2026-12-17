import { describe, expect, test } from 'bun:test'

import { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'
import { permissionAfterPluginRead } from '@/mexerica/plugins/turn-guard'

import { guardMcpWriteDoubts, hasActiveWriteDoubtForTool } from './write-doubt-permission'

import type { WriteDoubtSummary } from './write-doubt-types'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

const options = [
  { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
  { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
]

const bashCall = { toolCallId: 'call-1', title: 'Bash', rawInput: { command: 'rm -rf tmp' } }
const channelPostCall = {
  toolCallId: 'call-2',
  title: 'mcp__nuphos-tools__channel_post',
  rawInput: { channelId: 'woke-1', text: 'hi' },
}

const makeDoubt = (tool: string, readVerifiedInTurnKey?: string): WriteDoubtSummary => ({
  id: 'doubt-1',
  canonicalTool: tool,
  displayName: tool,
  inputHash: 'abc',
  argSummary: 'args',
  startedAt: new Date('2026-12-16T20:00:00.000Z'),
  doubtReason: 'timeout',
  doubtedAt: new Date('2026-12-16T20:01:00.000Z'),
  ...(readVerifiedInTurnKey ? { readVerifiedInTurnKey } : {}),
})

function runPermission(opts: {
  toolCall?: { toolCallId: string; title: string; rawInput?: unknown }
  doubt?: WriteDoubtSummary | null
  findDoubtError?: Error
  fullAccess?: boolean
  headless?: boolean
  offered?: typeof options
  resolution?:
    | { timedOut: true; reason: string }
    | { decision: 'approved' | 'rejected'; selectedOptionId?: string; reason?: string }
}) {
  const frames: Record<string, unknown>[] = []
  const settled: { id: string; settlement: string }[] = []
  const opened: string[] = []
  const discarded: string[] = []

  const outcome = permissionAfterPluginRead(
    {
      teamId: 't1',
      turnKey: 'turn-2',
      userId: 'u1',
      conversationId: 'conv-1',
      request: {
        sessionId: 's1',
        toolCall: opts.toolCall ?? bashCall,
        options: opts.offered ?? options,
      },
      emit: (frame) => frames.push(frame),
      handleTool: () => undefined,
      ...(opts.headless
        ? { run: { deadlineAt: 1, channelIds: ['woke-1'], trace: { route: 'agent.resource' } } }
        : {}),
    },
    {
      turnRead: async () => false,
      held: async () => false,
      bridge: {
        getSessionBypass: async () => opts.fullAccess ?? true,
        registerWait: async (args) => ({ ...args, waitId: 'w1', createdAt: 0 }),
        hasPendingMessages: async () => false,
        inOwnerBotChat: async () => true,
        awaitDecision: async () => {
          const res = opts.resolution ?? { decision: 'approved', selectedOptionId: 'allow-once' }

          if ('timedOut' in res) return { timedOut: true as const, reason: res.reason }

          return {
            timedOut: false as const,
            decision: {
              userId: 'u1',
              sessionId: 'conv-1',
              waitId: 'w1',
              resolvedAt: 1,
              payload: {
                decision: res.decision,
                ...(res.selectedOptionId ? { selectedOptionId: res.selectedOptionId } : {}),
                ...(res.reason ? { reason: res.reason } : {}),
              },
            },
          }
        },
      },
      writeDoubt: {
        reconcile: async () => 0,
        findDoubt: async () => {
          if (opts.findDoubtError) throw opts.findDoubtError

          return opts.doubt === undefined ? makeDoubt('Bash') : opts.doubt
        },
        markWaiting: async () => undefined,
        recordOpen: async (item) => {
          opened.push(item.toolCallId)

          return true
        },
        discardUnstarted: async (_t, _s, id) => {
          discarded.push(id)
        },
        settleDoubt: async (_t, _s, id, st) => {
          settled.push({ id, settlement: st })

          return true
        },
      },
    },
  )

  return { outcome, frames, settled, opened, discarded }
}

describe('write-doubt permission enforcement', () => {
  test('bypasses Full Access, strips allow_always, emits reason, and settles on allow_once', async () => {
    const res = runPermission({ fullAccess: true })

    expect(await res.outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'allow-once' } })
    const authFrame = res.frames.find(
      (f) => f.type === 'authorization-decision' && f.decision === 'require_auth',
    )
    const cardFrame = res.frames.find((f) => f.type === 'tool-approval-request')

    expect(authFrame?.reason).toBe('interrupted_write_doubt')
    expect(cardFrame?.options).toEqual([
      { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
      { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
    ])
    expect(res.settled).toEqual([{ id: 'doubt-1', settlement: 'redone_by_user' }])
    expect(res.opened).toEqual(['call-1'])
  })

  test('fails closed on forged allow_always, allow_always-only runtime, and store read errors', async () => {
    const forged = runPermission({
      resolution: { decision: 'approved', selectedOptionId: 'allow-always' },
    })

    expect(await forged.outcome).toEqual({ outcome: { outcome: 'cancelled' } })
    expect(forged.settled).toEqual([])

    const alwaysOnly = runPermission({
      offered: [{ optionId: 'allow-always', name: 'Always', kind: 'allow_always' }],
    })

    expect(await alwaysOnly.outcome).toEqual({ outcome: { outcome: 'cancelled' } })

    const dbErr = runPermission({ findDoubtError: new Error('mongo timeout') })

    expect(await dbErr.outcome).toEqual({
      outcome: { outcome: 'selected', optionId: 'allow-once' },
    })
    expect(
      dbErr.frames.find((f) => f.type === 'authorization-decision' && f.decision === 'require_auth')
        ?.reason,
    ).toBe('interrupted_write_doubt')
    expect(
      await hasActiveWriteDoubtForTool('t1', 's1', 'local_exec', async () => {
        throw new Error('down')
      }),
    ).toBe(true)
  })

  test('blocks unattended auto-approval and preserves doubt on timeout/supersede while settling on human deny', async () => {
    const headless = runPermission({
      toolCall: channelPostCall,
      doubt: makeDoubt('channel_post'),
      headless: true,
      fullAccess: false,
    })

    expect(await headless.outcome).toEqual({
      outcome: { outcome: 'selected', optionId: 'allow-once' },
    })
    expect(headless.frames.some((f) => f.type === 'tool-approval-request')).toBe(true)

    const timedOut = runPermission({ resolution: { timedOut: true, reason: 'timeout' } })

    expect(await timedOut.outcome).toEqual({ outcome: { outcome: 'cancelled' } })
    expect(timedOut.settled).toEqual([])
    expect(timedOut.discarded).toEqual(['call-1'])

    const superseded = runPermission({
      resolution: { decision: 'rejected', reason: 'superseded_by_user_message' },
    })

    expect(await superseded.outcome).toEqual({ outcome: { outcome: 'cancelled' } })
    expect(superseded.settled).toEqual([])

    const denied = runPermission({ resolution: { decision: 'rejected' } })

    expect(await denied.outcome).toEqual({ outcome: { outcome: 'cancelled' } })
    expect(denied.settled).toEqual([{ id: 'doubt-1', settlement: 'rejected_by_user' }])
  })

  test('guardMcpWriteDoubts records read checks and blocks blind MCP write retries', async () => {
    const reads: string[] = []
    let currentDoubt: WriteDoubtSummary | null = makeDoubt('channel_post')
    const mod: PreviewToolModule = {
      definitions: [],
      handlers: () => ({
        channel_read: async () => ({ content: [{ type: 'text', text: 'ok' }] }),
        channel_post: async () => ({ content: [{ type: 'text', text: 'posted' }] }),
      }),
    }
    const ctx: PreviewToolContext = {
      userId: 'u1',
      teamId: 't1',
      sessionId: 's1',
      turnKey: 'turn-2',
      locale: 'en',
    }
    const [guarded] = guardMcpWriteDoubts([mod], ctx, {
      findDoubt: async () => currentDoubt,
      markRead: async (_t, _s, k, tool) => {
        reads.push(`${k}:${tool}`)
        if (currentDoubt) currentDoubt = { ...currentDoubt, readVerifiedInTurnKey: k }
      },
    })
    const handlers = guarded!.handlers(ctx)

    const beforeRead = await handlers.channel_post!({})

    expect(beforeRead.isError).toBe(true)
    expect(JSON.stringify(beforeRead)).toContain('Run a read-only check first')

    await handlers.channel_read!({})
    expect(reads).toEqual(['turn-2:channel_read'])

    const afterReadUnapproved = await handlers.channel_post!({})

    expect(afterReadUnapproved.isError).toBe(true)
    expect(JSON.stringify(afterReadUnapproved)).toContain('explicit single-use user confirmation')

    currentDoubt = null
    const afterSettled = await handlers.channel_post!({})

    expect(afterSettled.isError).toBeUndefined()
  })

  test('direct handleOpenAbPermissionRequest remains export-compatible', () => {
    expect(typeof handleOpenAbPermissionRequest).toBe('function')
  })
})
