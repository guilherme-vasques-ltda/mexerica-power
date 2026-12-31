// The deliverable an Agent created or changed in the conversation, read from the tool's result.
import { payloadOf } from '../../research/sources.ts'

import { isDeliverableId } from './contract.ts'

/** Mexerica's own tool, under each prefix a runtime gives it; another server's never matches. */
const TOOL = /^(?:(?:mcp(?:__|[._]))?nuphos-tools(?:__|[._]|: ))?project_deliverables$/u

type CardPart = { toolName: string; state?: string; input?: unknown; output?: unknown }

/** Ids only: the title is read again with the access of whoever looks at the conversation. */
export function readDeliverableCard(
  part: CardPart,
): { projectId: string; deliverableId: string } | null {
  if (!TOOL.test(part.toolName) || part.state !== 'output-available') return null
  const action = (part.input as { action?: unknown } | null | undefined)?.action

  if (action !== 'create' && action !== 'update') return null
  const item = payloadOf(part.output)?.item as { id?: unknown; projectId?: unknown } | undefined

  return isDeliverableId(item?.id) && isDeliverableId(item.projectId)
    ? { projectId: item.projectId, deliverableId: item.id }
    : null
}

export const isDeliverableCardPart = (part: CardPart) => readDeliverableCard(part) !== null
