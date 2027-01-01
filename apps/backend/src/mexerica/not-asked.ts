// A question a kept answer met opens no card, so its call leaves no step either: an errored or
// finished request_user_decision would otherwise be drawn as a question that was never asked.

/** How the reply to such a question begins. */
export const NOT_ASKED = 'Not asked: '

/** The reply as each runtime adapter carries it: content, a wrapped result or an error. */
function isNotAsked(output: unknown): boolean {
  const outer = output as { result?: unknown; error?: { message?: unknown } } | null | undefined
  const inner = outer?.error?.message ?? outer?.result ?? output
  const content = (inner as { content?: unknown } | null | undefined)?.content ?? inner
  const first = Array.isArray(content) ? (content[0] as { text?: unknown })?.text : content

  return typeof first === 'string' && first.startsWith(NOT_ASKED)
}

/** Forgets such a call, unless its card already reached the screen. */
export function dropNotAsked(
  log: { states: Map<string, { hidden: boolean }>; discard(toolCallId: string): void },
  tool: string | null | undefined,
  update: { toolCallId: string; rawOutput?: unknown; contentText?: string },
): boolean {
  if (tool !== 'request_user_decision' || log.states.get(update.toolCallId)?.hidden === false)
    return false
  if (!isNotAsked(update.rawOutput) && !isNotAsked(update.contentText)) return false
  log.discard(update.toolCallId)

  return true
}
