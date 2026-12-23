// MEP-1782: an app sends back the revision of the question it showed, so an answer never counts for
// one the Bot changed meanwhile. An app from before it sends none, and answers as it always did.
import { findInputRequest } from '@/lib/agent/db/pending-decision'
import { AppError } from '@/lib/errors'

/** `send` as it is, but refused as a changed question, still open, when that is why it was not taken. */
export async function answeringRevision(
  asked: { sessionId: string; userId: string; requestId: string },
  revision: number | undefined,
  send: () => Promise<void>,
): Promise<void> {
  try {
    await send()
  } catch (error) {
    if (
      revision === undefined ||
      !(error instanceof AppError && error.code === 'decision_already_answered')
    )
      throw error
    const open = await findInputRequest(asked.sessionId, asked.userId, asked.requestId)

    if (!open || (open.revision ?? 0) === revision) throw error
    throw new AppError(409, 'decision_changed', 'This question changed. Read it again and answer.')
  }
}
