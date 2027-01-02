// A card a tool draws while it runs reaches only whoever is watching the live turn. These wait for
// the person, so the turn stores them too: the Agent's chat reads its cards from the stored turn,
// and a reopened app finds them there.
import type { createPreviewAssistantPartAccumulator } from '@/lib/claude-code-preview/preview-transcript'

/** The cards the server draws in the chat; the Agent's own call is a plain tool row. */
export const IMAGE_CARD = 'mexerica_image_order'
export const FAL_CARD = 'mexerica_fal_batch'
export const REPORT_CARD = 'mexerica_support_report'

const KEPT: ReadonlySet<unknown> = new Set([IMAGE_CARD, FAL_CARD, REPORT_CARD])

type ToolLog = {
  record(toolCallId: string, toolName: string, input: unknown): void
  complete(toolCallId: string, output: unknown): void
}

export function keepShownCard(
  log: ToolLog,
  order: Pick<ReturnType<typeof createPreviewAssistantPartAccumulator>, 'appendTool'>,
) {
  const kept = new Set<string>()

  return ({ type, toolCallId, toolName, input, output }: Record<string, unknown>): void => {
    if (typeof toolCallId !== 'string') return
    if (type === 'tool-input-available' && KEPT.has(toolName)) {
      kept.add(toolCallId)
      log.record(toolCallId, String(toolName), input)
      order.appendTool(toolCallId)
    } else if (type === 'tool-output-available' && kept.has(toolCallId)) {
      log.complete(toolCallId, output)
    }
  }
}
