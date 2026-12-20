import { agentConversations } from '@/lib/agent/db/shared'

type WebhookMarkDoc = {
  parentSessionId?: string
  webhookDispatched?: true
  metadata?: { source?: string }
}

const PROJECTION = { parentSessionId: 1, webhookDispatched: 1, 'metadata.source': 1 } as const

/**
 * Whether `sessionId` (or any ancestor up to its mode source) was opened or
 * driven by an external webhook dispatch. Full Access is unconditionally
 * suppressed for these conversations, even if the parent Bot has Full Access on.
 */
export async function webhookMarked(sessionId: string, source = sessionId): Promise<boolean> {
  const seen = new Set<string>()
  let current: string | undefined = sessionId

  while (current && !seen.has(current)) {
    seen.add(current)
    const doc: WebhookMarkDoc | null = await agentConversations().findOne(
      { sessionId: current },
      { projection: PROJECTION },
    )

    if (!doc) return false
    if (doc.webhookDispatched === true || doc.metadata?.source === 'webhook') return true
    current = current === source ? undefined : doc.parentSessionId
  }

  return false
}

export async function markSessionWebhookDispatched(sessionId: string): Promise<void> {
  await agentConversations().updateOne({ sessionId }, { $set: { webhookDispatched: true } })
}
