// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const PLAN_TOOL_CALL_PREFIX = 'acp-plan-'

const PLAN_TEXT_MAX_CHARS = 1_000

export const isReportedPlanId = (toolCallId: unknown): boolean =>
  typeof toolCallId === 'string' && toolCallId.startsWith(PLAN_TOOL_CALL_PREFIX)

/**
 * A stored part, in the streamed `tool-*` shape or the `tool` shape the transcript writes, that only shows the checklist an agent reported for its turn. The panel reads it
 * as the list-call shape, but it is not a call the agent ran: whatever replays history to a model
 * or to a recreated session must not present it as a tool that ran.
 */
export function isReportedPlanPart(part: unknown): boolean {
  if (!part || typeof part !== 'object') return false
  const { type, toolCallId } = part as { type?: unknown; toolCallId?: unknown }

  return (
    typeof type === 'string' &&
    (type === 'tool' || type.startsWith('tool-')) &&
    isReportedPlanId(toolCallId)
  )
}

/** The reported checklist as one marked line of history text. */
export function reportedPlanText(part: unknown): string {
  const todos = (part as { input?: { todos?: unknown } }).input?.todos
  const steps = (Array.isArray(todos) ? todos : []).flatMap((todo) => {
    const { content, status } = (todo ?? {}) as { content?: unknown; status?: unknown }

    return typeof content === 'string' && typeof status === 'string'
      ? [`${content} (${status})`]
      : []
  })
  const text = steps.join('; ')
  const body = text.length > PLAN_TEXT_MAX_CHARS ? `${text.slice(0, PLAN_TEXT_MAX_CHARS)}…` : text

  const detail = body ? `: ${body}` : ''

  return `[reported plan, not a tool run${detail}]`
}
