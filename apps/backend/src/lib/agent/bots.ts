// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { resolveNewConversationRuntime } from '@/lib/claude-code-preview/conversation-chat-route'
import { openAccountsToNewBot } from '@/mexerica/account-bots'
import { assertBotPlacement } from '@/mexerica/engine/choice'
import { gmailAccountsEnabled, legacyGmailAccount } from '@/mexerica/gmail-accounts'
import { publicBotsEnabled } from '@/mexerica/public-bots'
import { defaultCredentialAccess } from '@/routes/agent/credential-access'

import { initializeSessionBypass } from './auto-mode/store'
import { derivedAvatar } from './bot-avatars'
import { botChange, upsertConversationShell } from './db'
import { noConversationCredentials } from './db/credential-access'
import { logError } from '@/lib/observability'

import type { BotAvatar, BotAvatarBackground } from './bot-avatars'
import type { AgentConversation, AgentCredentialAccess } from './db'
import type { BotChangeSource } from './db/timeline-events'

export type NewBot = {
  /** What is making it, for the record kept with its face. */
  source: BotChangeSource
  /** Reviewed by the owner before creation. Only set on the initial insert. */
  instructions?: string
  onboarding?: boolean
  starter?: 'coordinate'
  visualOnlyAvatar?: true
  locale?: string
  title?: string
  /** A face from either catalog (see isBotAvatar); left out, the one its id selects. */
  avatar?: BotAvatar
  background?: BotAvatarBackground
  /** Any teammate may find it and bring it into a chat (#5683). Left out, it is private. */
  public?: boolean
  /** Mexerica (MEP-1574): reserved from other Bots from its first write; never public. */
  reserved?: true
  /** Mexerica (MEP-1974): born as this project's own Bot; never public. */
  projectBotOf?: string
  /** Mexerica (MEP-1954): its owner makes it in the signed-in app, never an agent or a token. */
  madeByOwner?: boolean
  /** Only the new external migration requires a separate choice for each account. */
  migration?: boolean
  recovery?: Pick<import('@/mexerica/bot-migration/recovery').ImportRecovery, 'shell' | 'mode'>
  agentRuntime?: NonNullable<AgentConversation['agentRuntime']>
  runtimeId?: string
  runtimeLabel?: string
  initialModel?: string
  /**
   * What a Bot an agent makes may use: its maker's own selection, null when it has none,
   * so it never gets more than its maker. Left out, everything its owner may use.
   */
  credentialAccess?: AgentCredentialAccess | null
}

/**
 * A Bot exists, with the name and face its maker chose, before anyone types:
 * "+" on Bots and the create_bot tool. `userId` owns it, so it is their 1:1 chat.
 * A person's Bot may use everything its owner may use, as a new chat does (#4158);
 * an agent's, what that agent may.
 * `bypass` is its permission mode: full access when a person chose it, the
 * caller's own mode when an agent made it.
 */
export async function createBot(
  userId: string,
  teamId: string,
  bypass: boolean,
  bot: NewBot,
  sessionId: string = randomUUID(),
) {
  const avatar = bot.avatar ?? derivedAvatar(sessionId)
  const title = bot.title ?? 'New Bot'
  const { source } = bot
  const isPublic = Boolean(bot.public) && !bot.reserved && !bot.projectBotOf && publicBotsEnabled()
  // Stored on its runtime before its first turn, so every list shows the right mark.
  const { agentRuntime, runtimeId, runtimeLabel } = bot.agentRuntime
    ? bot
    : await resolveNewConversationRuntime(teamId, userId, bot.runtimeId)

  assertBotPlacement(agentRuntime, runtimeId, source.via)
  const background = bot.background === 'none' ? undefined : bot.background
  const migratedBot = source.via === 'bot_import' && bot.migration === true
  const madeByOwner = bot.madeByOwner && !migratedBot
  const selection = migratedBot ? noConversationCredentials(userId) : bot.credentialAccess
  const credentialAccess =
    selection === undefined
      ? await defaultCredentialAccess(teamId, userId).catch((err: unknown) => {
          // A Bot that can use nothing yet asks its owner to choose; better than no Bot.
          logError('agent.bot.default_credentials.error', err, { user_id: userId, team_id: teamId })

          return null
        })
      : selection

  if (gmailAccountsEnabled()) await legacyGmailAccount(userId, teamId)
  await upsertConversationShell(
    {
      sessionId,
      userId,
      teamId,
      title,
      firstMessage: '',
      ...(credentialAccess ? { credentialAccess } : {}),
      bot: {
        avatar,
        ...(bot.visualOnlyAvatar ? { visualOnlyAvatar: true } : {}),
        ...(background ? { background } : {}),
        ...(isPublic ? { public: true } : {}),
        ...(bot.reserved ? { reserved: true as const } : {}),
        ...(bot.projectBotOf ? { projectBotOf: bot.projectBotOf } : {}),
        ...(madeByOwner ? { madeByOwner: true as const } : {}),
        ...(migratedBot ? { migratedBot: true as const } : {}),
        change: botChange({ actorId: userId, ...source }, avatar),
      },
      ...(bot.instructions ? { instructions: bot.instructions } : {}),
      ...(!bot.instructions && bot.starter ? { botStarter: bot.starter } : {}),
      ...(bot.onboarding ? { botOnboarding: 'pending' as const } : {}),
      ...(bot.locale ? { locale: bot.locale } : {}),
      agentRuntime,
      ...((agentRuntime === 'mexerica-engine' || migratedBot) && bot.initialModel
        ? { initialModel: bot.initialModel }
        : {}),
      ...(runtimeId ? { runtimeId, ...(runtimeLabel ? { runtimeLabel } : {}) } : {}),
    },
    undefined,
    bot.recovery?.shell,
  )
  await initializeSessionBypass(sessionId, userId, bypass, bot.recovery?.mode)
  if (madeByOwner && !bot.projectBotOf) await openAccountsToNewBot(userId, teamId, sessionId)

  return {
    sessionId,
    title,
    avatar,
    public: isPublic,
    ...(background ? { avatarBackground: background } : {}),
  }
}
