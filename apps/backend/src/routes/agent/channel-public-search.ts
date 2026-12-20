import { admitPublicSearch } from '@/mexerica/engine/public-search'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

export async function channelSearchConsent(
  c: Context<{ Variables: AuthVariables }>,
  channel: AgentConversation,
  teamId: string,
  text: string,
  { upload, replyTo, mentions }: Record<string, unknown>,
) {
  const publicSearch = await admitPublicSearch(channel, {
    userId: c.get('userId'),
    teamId,
    text,
    signedIn: Boolean(c.get('sessionId') && !c.get('cliToken') && !c.get('agentRun')),
    plain:
      upload === undefined &&
      replyTo === undefined &&
      (mentions === undefined || (Array.isArray(mentions) && mentions.length === 0)),
  })

  return publicSearch ? { publicSearch } : {}
}
