// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { abandonPendingPreviewWaits } from './decision-waiter'
import { OpenAbAcpClient } from './openab-acp-client'

import type { AgentConversation } from '@/lib/agent/db'

/** Tells the runtime at this address to stop the conversation's turn. */
export async function cancelRuntimeTurn(
  endpoint: { url: string; authKey: string },
  conversation: Pick<AgentConversation, 'userId' | 'sessionId'>,
  openabSessionId: string,
): Promise<void> {
  const client = await OpenAbAcpClient.connect({
    ...endpoint,
    connectTimeoutMs: 3_000,
    callTimeoutMs: 3_000,
  })

  try {
    await client.initialize()
    client.cancel(openabSessionId, true)
    // Round-trip after the notification confirms delivery, not completion.
    await client.getSessionExecutionState(openabSessionId)
  } finally {
    client.close()
  }
  // A cancelled turn has no one left to answer its cards, so nothing may stay
  // parked on them.
  await abandonPendingPreviewWaits({
    userId: conversation.userId,
    sessionId: conversation.sessionId,
    reason: 'turn_cancelled',
  }).catch(() => undefined)
}
