import { agentConversations } from '@/lib/agent/db/shared'

import type { ClientSession } from 'mongodb'

/** The last position a rewind took a message from in this conversation, or -1. */
export const rewoundUpTo = async (
  scope: { sessionId: string; userId: string },
  session?: ClientSession,
): Promise<number> =>
  (await agentConversations().findOne(scope, { projection: { mexericaIndexFloor: 1 }, session }))
    ?.mexericaIndexFloor ?? -1
