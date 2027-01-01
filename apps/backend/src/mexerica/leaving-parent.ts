// The database layer moves a conversation out from under another; what it keeps then is worked out
// from the connectors, which import that layer. They give it their function here instead.
import type { AgentConversation } from '@/lib/agent/db'

type Kept = {
  $set?: Pick<AgentConversation, 'credentialAccess' | 'mexericaGmailGrant' | 'heldFromBot'>
  $unset?: Record<string, ''>
}
type Keep = (sessionId: string) => Promise<Kept | null>

let keep: Keep | undefined

export function setKeptOnLeaving(next: Keep): void {
  keep = next
}

/** Refuses rather than let a conversation out with more than it had. */
export async function keptOnLeaving(sessionId: string): Promise<Kept | null> {
  if (!keep) throw new Error('held-access is not loaded')

  return keep(sessionId)
}
