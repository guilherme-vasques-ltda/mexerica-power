import { toolError, toolResult } from '@/lib/mcp/protocol'

import { planStatus, statusTurn } from './live'
import { statusCall } from './target'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

const TOOL = 'plugin_status'
const REFUSAL =
  'Not read: the authorization for this plan no longer covers this call. Call plugin_status again once, so the person can be asked.'

/** The number Claude Code gives the call it was allowed to run; undefined in a batch or without it. */
export function calledToolUse(payload: unknown): string | undefined {
  const meta = (payload as { params?: { _meta?: unknown } } | null)?.params?._meta
  const id = (meta as Record<string, unknown> | null | undefined)?.['claudecode/toolUseId']

  return typeof id === 'string' && id.length > 0 && id.length <= 200 ? id : undefined
}

/** Runs a plan-progress read against the use its approval reserved, if there is one. */
export function withPlanStatus<T extends { tools: Record<string, ToolHandler> }>(
  loaded: T,
  ctx: PreviewToolContext,
  payload: unknown,
  deps: {
    approval: Pick<typeof planStatus, 'execute'>
    turn: typeof statusTurn
  } = { approval: planStatus, turn: statusTurn },
): T {
  const ordinary = loaded.tools[TOOL]

  if (!ordinary || !ctx.callerTurnKey || ctx.callerTurnKey !== ctx.turnKey) return loaded
  const handler: ToolHandler = async (args) => {
    const turn = await deps.turn(ctx).catch(() => undefined)

    if (!turn) return ordinary(args)
    const call = calledToolUse(payload)
    const input = statusCall.safeParse(args)
    const result = await deps.approval.execute(
      turn,
      call,
      { ctx, call: call ?? '', planId: input.success ? input.data.planId : '' },
      input.success ? input.data : undefined,
    )

    if (result.kind === 'fallback') return ordinary(args)

    return result.kind === 'status' ? toolResult({ plans: [result.status] }) : toolError(REFUSAL)
  }

  return { ...loaded, tools: { ...loaded.tools, [TOOL]: handler } }
}
