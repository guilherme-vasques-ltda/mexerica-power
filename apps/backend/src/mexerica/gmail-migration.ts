import { getConversation } from '@/lib/agent/db'
import { isLiveBotOf } from '@/lib/agent/db/read-state'

import { legacyGmailAccount } from './gmail-accounts'
import { gmailGenericEnabled, migrateGmailBot } from './gmail-generic'
import { gmailAccountId, legacyGmailId } from './gmail-policy'

type Bot = NonNullable<Awaited<ReturnType<typeof getConversation>>>

/** The account a bot used under the Gmail-only rule: its active choice, or the legacy one. */
export async function gmailActiveIdOf(bot: Bot, teamId: string): Promise<string | null> {
  const stored = bot.mexericaGmailGrant
  const legacy = stored ? undefined : await legacyGmailAccount(bot.userId, teamId)
  const providers = bot.credentialAccess?.personalCredentialIds

  return gmailAccountId(
    stored,
    !providers || providers.includes('gmail'),
    legacyGmailId(legacy, bot.createdAt),
  )
}

/**
 * Moves one bot's Gmail access to the generic permissions before they are shown or saved,
 * so a first choice made on the new screen is never read back as an older one.
 */
export async function migrateGmailBotOf(
  userId: string,
  teamId: string,
  botId: string,
): Promise<void> {
  if (!gmailGenericEnabled()) return
  const bot = await getConversation(botId, userId, teamId)

  if (!isLiveBotOf(bot, userId, teamId)) return
  await migrateGmailBot({ teamId, botId, userId }, await gmailActiveIdOf(bot, teamId))
}
