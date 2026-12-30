// The name the side panel shows beside each tab: whose work it is, not the product's.
import { agentConversations } from '@/lib/agent/db/shared'
import { BRAND_NAME } from '@/mexerica/brand'

const MAX_NAME = 80

export async function agentNameOf(sessionId: string): Promise<string> {
  try {
    const conversation = await agentConversations().findOne(
      { sessionId },
      { projection: { title: 1 } },
    )

    return conversation?.title?.trim().slice(0, MAX_NAME) || BRAND_NAME
  } catch {
    // Only a label: work in Chrome does not wait for it.
    return BRAND_NAME
  }
}
