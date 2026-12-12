import { isBot } from '@/lib/agent/db/access'

import { isBerga } from './marker'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export function coordinatorRole(
  row: AgentConversation | null | undefined,
  ctx: Pick<PreviewToolContext, 'userId' | 'teamId'>,
) {
  // A coordinator with invalid ownership must never fall back to the full tool set.
  if (isBerga(row)) return 'leader'
  if (
    row &&
    isBot(row) &&
    !row.archivedAt &&
    !row.parentSessionId &&
    !row.external &&
    row.userId === ctx.userId &&
    row.teamId === ctx.teamId
  )
    return 'specialist'
}
