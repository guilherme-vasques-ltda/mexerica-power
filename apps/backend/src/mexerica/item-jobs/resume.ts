// MEP-1783: starts the job an interrupted opening left ready, instead of making another.
import { getConversationBySessionId } from '@/lib/agent/db'
import { startThreadTurn } from '@/lib/agent/thread-bridge'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

/** Finishes an opening a stopped server left behind, on the job it had already made. */
export async function resume(ctx: PreviewToolContext, jobId: string, prompt: string) {
  const job = await getConversationBySessionId(jobId)

  if (!job?.delegation?.ready || job.archivedAt) return null

  return startThreadTurn({
    ...ctx,
    targetSessionId: jobId,
    messageId: `delegation-${jobId}`,
    prompt,
  })
}
