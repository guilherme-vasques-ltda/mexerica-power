// Loops (MEP-994): the Bot's tools to schedule a check on itself, list its checks and settle one.
// They act only on the conversation the turn runs in, and a check's wake-up approves nothing.
import { config } from '@/config'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { AppError } from '@/lib/errors'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { scheduleSchema, resolveSchema, reportSchema } from './input'
import { DEFAULT_MAX_CHECKS, isForgotten, visibleChecks } from './policy'
import { listLoops, recordLoopVerdict, scheduleLoop, settleLoop } from './service'

import type { Loop } from './store'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

export const SCHEDULE_TOOL = 'loop_schedule'
export const LIST_TOOL = 'loop_list'
export const REPORT_TOOL = 'loop_report'
export const RESOLVE_TOOL = 'loop_resolve'

const definitions = [
  {
    name: SCHEDULE_TOOL,
    description:
      'Save a requested or promised follow-up now. No approval for a private status check. Return only reason and check, e.g. {"reason":"Review","check":"Check review status and tell me here when complete."}. ' +
      'Add inMinutes only for a requested delay. For merge notification only, include mergeUrl copied exactly from a linked PR. Do not invent links or dates. ' +
      `Defaults: 15 minutes, ${String(DEFAULT_MAX_CHECKS)} checks, 7 days. The server checks linked merges directly. Other checks wake you with increasing delays until loop_resolve. Confirm nextCheckAt after success.`,
    inputSchema: toolInputJsonSchema(scheduleSchema),
  },
  {
    name: LIST_TOOL,
    description:
      "List this conversation's loops: open ones with their next check, and those that ended this week.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: REPORT_TOOL,
    description:
      'Record a structured progress check on an open loop using a "## Verdict" or "## Veredito" section with lines "- ITEM: STATE - short reason". ' +
      'Keeps the previous check so the person immediately sees what changed.',
    inputSchema: toolInputJsonSchema(reportSchema),
  },
  {
    name: RESOLVE_TOOL,
    description:
      'End one of your loops: "done" once what it waited for is settled, "gave_up" when it will not be, "cancelled" when it is no longer needed. Its pending check is taken back. ' +
      'Optional note may end with a "## Verdict" or "## Veredito" section to record the final state change.',
    inputSchema: toolInputJsonSchema(resolveSchema),
  },
] as const

/** What the Bot reads of a loop: no ids of people, no token counts. */
export function loopView(loop: Loop) {
  return {
    loopId: loop._id.toHexString(),
    reason: loop.reason,
    status: loop.status,
    checks: visibleChecks(loop),
    maxChecks: loop.maxChecks,
    nextCheckAt: loop.status === 'active' ? loop.nextCheckAt?.toISOString() : undefined,
    deadlineAt: loop.deadlineAt.toISOString(),
    ...(loop.outcome ? { outcome: loop.outcome } : {}),
    ...(loop.verdict ? { verdict: loop.verdict } : {}),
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
export function loopToolModule(enabled = config.mexericaLoops): PreviewToolModule {
  if (!enabled) return { definitions: [], handlers: () => ({}) }

  return {
    definitions,
    handlers: (ctx) => ({
      [SCHEDULE_TOOL]: guarded(async (args) => {
        const problem = scheduleProblem(ctx)

        if (problem) return toolError(problem)
        const { label: _label, ...input } = args
        const data = scheduleSchema.safeParse(input)

        if (!data.success) return toolError('Invalid arguments. Check the tool definition.')
        const loop = await scheduleLoop({
          ...scopeOf(ctx),
          requestedBy: ctx.userId,
          agentCaller: true,
          requestId: ctx.ownerRequestId ?? ctx.callerTurnKey ?? ctx.turnKey,
          locale: ctx.locale,
          request: data.data,
        })

        return toolResult(loopView(loop))
      }),
      [LIST_TOOL]: guarded(async () =>
        toolResult({ loops: (await listLoops(scopeOf(ctx))).map(loopView) }),
      ),
      [REPORT_TOOL]: guarded(async (args) => {
        const data = reportSchema.safeParse(args)

        if (!data.success) return toolError('Invalid arguments. Check the tool definition.')
        const loop = await recordLoopVerdict(scopeOf(ctx), data.data.loopId, data.data.report)

        return toolResult(loopView(loop))
      }),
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
