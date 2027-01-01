// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentMessages } from '@/lib/agent/db/shared'
import { tookOthersAnswer } from '@/mexerica/others-answer-mark'

import type { AgentMessage } from '@/lib/agent/db/shared'

/** The most messages an automatic reply reads since the owner's last message; more refuses. */
export const OWNER_SPAN_LIMIT = 200

/** Everything since the owner's last message, that message included; null when not found or too long. */
export async function liveOwnerSpan(
  userId: string,
  sessionId: string,
): Promise<AgentMessage[] | null> {
  const anchor = await agentMessages().findOne(
    {
      sessionId,
      userId,
      role: 'user',
      'metadata.sender.type': 'user',
      'metadata.sender.id': userId,
    },
    { sort: { index: -1 }, projection: { index: 1 } },
  )

  if (!anchor) return null
  const docs = await agentMessages()
    .find({ sessionId, userId, index: { $gte: anchor.index } })
    .sort({ index: 1 })
    .limit(OWNER_SPAN_LIMIT + 1)
    .toArray()

  return docs.length > OWNER_SPAN_LIMIT ? null : docs
}

/** What the gate reads about the stretch an automatic reply would answer. */
export type SpanDeps = {
  /** Everything since the owner's last message, that message included; null when not found or too long. */
  readOwnerSpan: (userId: string, sessionId: string) => Promise<AgentMessage[] | null>
  /** Whether a colleague's kept answer reached the Agent since then, with no step to show it. */
  tookOthersAnswer: (sessionId: string, since: Date) => Promise<boolean>
}

export const liveSpanDeps: SpanDeps = { readOwnerSpan: liveOwnerSpan, tookOthersAnswer }
