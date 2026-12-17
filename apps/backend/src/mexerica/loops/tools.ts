// Loops (MEP-994): the Bot's tools to schedule a check on itself, list its checks and settle one.
// They act only on the conversation the turn runs in, and a check's wake-up approves nothing.
import { z } from 'zod'

import { mexericaLoopsEnabled } from '@/config/mexerica-loops'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { AppError } from '@/lib/errors'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import {
  DEFAULT_MAX_CHECKS,
  MAX_CHECK,
  MAX_CHECKS,
  MAX_OUTCOME,
  MAX_REASON,
  isForgotten,
} from './policy'
import { listLoops, scheduleLoop, settleLoop } from './service'

import type { Loop } from './store'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

export const SCHEDULE_TOOL = 'loop_schedule'
export const LIST_TOOL = 'loop_list'
export const RESOLVE_TOOL = 'loop_resolve'

const scheduleSchema = z.object({
  reason: z.string().min(1).max(MAX_REASON),
  check: z.string().min(1).max(MAX_CHECK),
  inMinutes: z.number().int().min(10).max(43_200).optional(),
  at: z.string().max(40).optional(),
  maxChecks: z.number().int().min(1).max(MAX_CHECKS).optional(),
  deadlineHours: z.number().int().min(1).max(720).optional(),
})

const resolveSchema = z.object({
  loopId: z.string().min(1).max(40),
  outcome: z.enum(['done', 'gave_up', 'cancelled']).default('done'),
  note: z.string().max(MAX_OUTCOME).optional(),
})

const definitions = [
  {
    name: SCHEDULE_TOOL,
    description:
      'Schedule a check on yourself in this same conversation, so you do not forget something that is not ready yet: a merge, a review, a store or extension approval, a deploy, a reply from someone. ' +
      'Use it when you promised to follow up or when the next step waits on something outside this chat; not for work you can do now, and not for recurring automations. ' +
      'You are woken with the reason and what to check. If it is still not settled, the next check is scheduled on its own with growing waits (15 min, 1 h, 4 h, then daily) until maxChecks or the deadline; call loop_resolve once it is settled. ' +
      `Defaults: first check in 15 minutes, ${String(DEFAULT_MAX_CHECKS)} checks, deadline in 7 days. Each check costs a turn, so pick the fewest that work. ` +
      'Tell the person in one line that you will check again and when.',
    inputSchema: toolInputJsonSchema(scheduleSchema),
  },
  {
    name: LIST_TOOL,
    description:
      "List this conversation's loops: open ones with their next check, and those that ended this week.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: RESOLVE_TOOL,
    description:
      'End one of your loops: "done" once what it waited for is settled, "gave_up" when it will not be, "cancelled" when it is no longer needed. Its pending check is taken back.',
    inputSchema: toolInputJsonSchema(resolveSchema),
  },
] as const

/** What the Bot reads of a loop: no ids of people, no token counts. */
export function loopView(loop: Loop) {
  return {
    loopId: loop._id.toHexString(),
    reason: loop.reason,
    status: loop.status,
    checks: loop.checks,
    maxChecks: loop.maxChecks,
    nextCheckAt: loop.status === 'active' ? loop.nextCheckAt?.toISOString() : undefined,
    deadlineAt: loop.deadlineAt.toISOString(),
    ...(loop.outcome ? { outcome: loop.outcome } : {}),
    ...(isForgotten(loop) ? { manyChecksWithoutResult: true } : {}),
  }
}

/** Why loops cannot be scheduled from this turn, or null. */
export function scheduleProblem(ctx: PreviewToolContext): string | null {
  // A check's own turn (and any automation) does not start more loops: its loop already retries.
  if (ctx.turnOrigin === 'trigger')
    return 'Loops are scheduled from a conversation with a person; this check is already retried on its own.'

  return null
}

const owner = (ctx: PreviewToolContext) => ctx.conversationOwnerUserId ?? ctx.userId

const scopeOf = (ctx: PreviewToolContext) => ({
  userId: owner(ctx),
  teamId: ctx.teamId,
  sessionId: ctx.sessionId,
})

const guarded =
  (run: ToolHandler): ToolHandler =>
  async (args) => {
    try {
      return await run(args)
    } catch (error) {
      if (error instanceof AppError) return toolError(error.message)
      throw error
    }
  }

/** The loop tools; none while Loops are switched off on this server. */
export function loopToolModule(enabled = mexericaLoopsEnabled()): PreviewToolModule {
  if (!enabled) return { definitions: [], handlers: () => ({}) }

  return {
    definitions,
    handlers: (ctx) => ({
      [SCHEDULE_TOOL]: guarded(async (args) => {
        const problem = scheduleProblem(ctx)

        if (problem) return toolError(problem)
        const data = scheduleSchema.safeParse(args)

        if (!data.success) return toolError('Invalid arguments. Check the tool definition.')
        const loop = await scheduleLoop({
          ...scopeOf(ctx),
          requestedBy: ctx.userId,
          request: data.data,
        })

        return toolResult(loopView(loop))
      }),
      [LIST_TOOL]: guarded(async () =>
        toolResult({ loops: (await listLoops(scopeOf(ctx))).map(loopView) }),
      ),
      [RESOLVE_TOOL]: guarded(async (args) => {
        const data = resolveSchema.safeParse(args)

        if (!data.success) return toolError('Invalid arguments. Check the tool definition.')
        const loop = await settleLoop(
          scopeOf(ctx),
          data.data.loopId,
          data.data.outcome,
          data.data.note,
        )

        return toolResult(loopView(loop))
      }),
    }),
  }
}
