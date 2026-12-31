// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getConversationBySessionId, updateBotSelf } from '@/lib/agent/db'
import { isBotChat } from '@/lib/agent/db/archive'
import { agentConversations, withTeamScope } from '@/lib/agent/db/shared'
import { isUnnamedTask } from '@/lib/agent/title-fallback'

import { chatSettingsAvailable } from './catalog'

import type { AgentConversation } from '@/lib/agent/db'
import type { BotSelfUpdate } from '@/lib/agent/db/maintenance'

type Scope = { sessionId: string; userId: string; teamId: string | undefined }

export type SelfEditDeps = {
  available: () => boolean
  load: (sessionId: string) => Promise<AgentConversation | null>
  /** Writes `$set` only while the filter still holds; false when it no longer does. */
  write: (filter: Record<string, unknown>, set: Record<string, unknown>) => Promise<boolean>
}

const defaults: SelfEditDeps = {
  available: () => chatSettingsAvailable(),
  load: getConversationBySessionId,
  write: async (filter, set) =>
    (await agentConversations().updateOne(filter, { $set: set })).matchedCount > 0,
}

const NEEDS_CARD =
  'Changing your name or face needs the approval of the person you work for: propose it with mexerica_settings_propose (setting `bot.name` or `bot.avatar`) and they decide in a card.'
const INSTRUCTIONS_NEED_CARD =
  'Changing your standing instructions needs the approval of the person you work for: propose the complete new text with mexerica_settings_propose (setting `bot.instructions`) and they decide in a card.'
const RENAME_NEEDS_CARD =
  "This conversation is a Bot or a Bot's chat, and the Bot's name is a setting: propose it with mexerica_settings_propose (setting `bot.name`) from that Bot's chat, and the person decides in a card."
const NOT_FINISHED =
  'Setup could not be finished: your instructions changed meanwhile, setup is not active, or a preference question is still open.'

const changes = (field: string | undefined, now: string | undefined) =>
  field !== undefined && field !== (now ?? '').trim()

/**
 * With chat settings on, a Bot no longer changes its own name, face or instructions by itself:
 * its name, face and instructions all go through the authorization card.
 * Nothing it passed is written again; finishing setup only marks it finished, and only while the
 * instructions are still the ones it saw. Returns the update to apply, or why it is refused.
 */
export async function selfEditUnderCard(
  scope: Scope,
  update: BotSelfUpdate,
  deps: SelfEditDeps = defaults,
): Promise<BotSelfUpdate | string> {
  if (!deps.available()) return update
  const bot = await deps.load(scope.sessionId)

  if (changes(update.instructions, bot?.instructions)) return INSTRUCTIONS_NEED_CARD
  if (changes(update.title, bot?.title) || changes(update.avatar, bot?.avatar)) return NEEDS_CARD
  if (!update.botOnboarding) return {}
  const finished = await deps.write(
    withTeamScope(
      {
        sessionId: scope.sessionId,
        userId: scope.userId,
        avatar: { $exists: true },
        botOnboarding: 'active',
        instructions: bot?.instructions,
        inputRequests: { $not: { $elemMatch: { status: 'open', category: 'preference' } } },
      },
      scope.teamId,
    ),
    { botOnboarding: 'completed' },
  )

  return finished ? {} : NOT_FINISHED
}

/**
 * A Bot's name is a human-controlled setting (also used in external provenance stamps, MEP-900):
 * a Bot or its chat is NEVER renamed via `rename_conversation`, even when `MEXERICA_CHAT_SETTINGS`
 * is off. For non-Bot conversations, returns null when the flag is off so the rename runs as before.
 */
export async function renameUnderCard(
  args: Scope & { title: string; onlyIfUnnamed: boolean },
  deps: SelfEditDeps = defaults,
): Promise<Record<string, unknown> | null> {
  const { sessionId, userId, title } = args
  const target = await deps.load(sessionId)

  if (target?.userId === userId && (target.avatar || isBotChat(target)))
    return { error: RENAME_NEEDS_CARD }
  if (!deps.available()) return null
  const notBot = {
    sessionId,
    userId,
    avatar: { $exists: false },
    $nor: [
      {
        kind: 'channel',
        group: { $ne: true },
        title: { $in: [null, ''] },
        agentSessionIds: { $size: 1 },
        participantIds: { $not: { $elemMatch: { $ne: userId } } },
      },
    ],
  }

  if (args.onlyIfUnnamed)
    return target &&
      isUnnamedTask(target) &&
      (await deps.write(
        { ...notBot, titleManuallySet: { $ne: true } },
        { title, titleNamed: title },
      ))
      ? { session_id: sessionId, title }
      : { session_id: sessionId, kept: 'It already has a name someone chose.' }
  const next = title.trim()
  const renamed =
    next.length > 0 &&
    next.length <= 120 &&
    (await deps.write(withTeamScope(notBot, args.teamId), { title: next, titleManuallySet: true }))

  return renamed
    ? { session_id: sessionId, title }
    : { error: 'Conversation not found or not owned by the user in this workspace.' }
}

/**
 * A Bot's own edit through update_self: what the card rules leave of it is written, and the
 * changes come back without the text of its instructions. A refusal is its reason; null when
 * the Bot could not be updated.
 */
export async function updateSelfUnderCard(
  scope: Scope,
  update: BotSelfUpdate,
): Promise<boolean | string> {
  const allowed = await selfEditUnderCard(scope, update)

  if (typeof allowed === 'string') return allowed
  if (Object.keys(allowed).length === 0) return true

  return updateBotSelf(scope.sessionId, scope.userId, scope.teamId, allowed, 'update_self')
}
