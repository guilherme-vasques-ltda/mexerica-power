import { agentTriggers } from '@/lib/agent/trigger-db'
import { logError } from '@/lib/observability'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

/** A failed look leaves the items out, and create_thread as it always was. */
export async function runsHere(ctx: PreviewToolContext): Promise<boolean> {
  try {
    const trigger = await agentTriggers().findOne(
      {
        userId: ctx.conversationOwnerUserId ?? ctx.userId,
        targetSessionId: ctx.sessionId,
        itemJobs: true,
      },
      { projection: { _id: 1 } },
    )

    return trigger !== null
  } catch (error) {
    logError('mexerica.item_jobs.tool_lookup_failed', error, { session_id: ctx.sessionId })

    return false
  }
}
