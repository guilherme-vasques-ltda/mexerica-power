// A tool's result that arrives after its turn is written straight onto the card the chat already
// kept (MEP-194). Its error text is kept only when that card names the call and it is not one whose
// result goes to the model only; otherwise only that it failed is kept.
import { agentMessages } from '@/lib/agent/db/shared'
import { nuphosToolName } from '@/lib/claude-code-preview/preview-agent-update'

import { shownToolError } from './model-only'

type KeptCard = { type?: unknown; input?: unknown }

/** The tool a kept card was recorded under, or undefined when the card does not name it. */
function cardTool(card: KeptCard): string | undefined {
  const name = typeof card.type === 'string' ? card.type.replace(/^tool-/, '') : ''

  return name && name !== card.type && name !== 'tool' ? (nuphosToolName(name) ?? name) : undefined
}

/** The error to keep for a late failure: the fallback unless every kept card for it may show it. */
export async function keptLateToolError(
  scope: { sessionId: string; userId: string },
  update: { toolCallId: string; contentText?: string; rawOutput?: unknown },
  fallback: string,
): Promise<string> {
  const messages = await agentMessages()
    .find(
      { ...scope, 'parts.toolCallId': update.toolCallId },
      { projection: { parts: { $elemMatch: { toolCallId: update.toolCallId } } } },
    )
    .toArray()
  const cards = messages.flatMap(({ parts }) => parts as KeptCard[])
  const shown = cards.map((card) => {
    const tool = cardTool(card)

    return tool ? shownToolError(tool, card.input, update, fallback) : fallback
  })

  const [first] = shown

  return first !== undefined && shown.every((text) => text === first) ? first : fallback
}
