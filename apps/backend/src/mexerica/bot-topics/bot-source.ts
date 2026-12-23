import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'

import { resolveBotTopicRoot } from './root'

import type { CredentialSource } from '@/lib/agent/db/credential-source'

export type BotSource = CredentialSource & {
  /** Asked from a private topic of the Bot, or a Task below one. */
  topic?: true
}

/**
 * As `credentialSourceOf`, but a private topic leads to its Bot, so what the owner allowed and chose
 * for the Bot holds there too. The topic still has no other credential, and one whose Bot is gone,
 * shared or no longer theirs has no source.
 */
export async function botSourceOf(sessionId: string): Promise<BotSource | null> {
  const source = await credentialSourceOf(sessionId)

  if (!source?.botTopicOf) return source
  const bot = await resolveBotTopicRoot(source, false)

  return (
    bot && { ...bot, credentialAccess: noConversationCredentials(bot.userId), topic: true as const }
  )
}
