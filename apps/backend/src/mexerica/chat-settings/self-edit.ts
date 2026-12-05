import { getConversationBySessionId } from '@/lib/agent/db'
import { isBotChat } from '@/lib/agent/db/archive'

import { chatSettingsAvailable } from './catalog'

import type { AgentConversation } from '@/lib/agent/db'
import type { BotSelfUpdate } from '@/lib/agent/db/maintenance'

type Load = (sessionId: string) => Promise<AgentConversation | null>

const NEEDS_CARD =
  'Changing your name or face needs the approval of the person you work for: propose it with mexerica_settings_propose (setting `bot.name` or `bot.avatar`) and they decide in a card.'
const SCREEN_ONLY =
  'Your standing instructions are changed by the person you work for in Bot details: tell them what to write there.'
const RENAME_NEEDS_CARD =
  "This conversation is a Bot or a Bot's chat, and the Bot's name is a setting: propose it with mexerica_settings_propose (setting `bot.name`) from that Bot's chat, and the person decides in a card."

const changes = (field: string | undefined, now: string | undefined) =>
  field !== undefined && field !== (now ?? '').trim()

/**
 * With chat settings on, a Bot no longer changes its own name, face or instructions by itself:
 * the name and face go through the authorization card, the instructions through Bot details.
 * A field passed with its current value is left out, so nothing is written over a newer value;
 * only finishing setup still carries the instructions, which it requires.
 */
export async function selfEditUnderCard(
  sessionId: string,
  update: BotSelfUpdate,
  available = chatSettingsAvailable(),
  load: Load = getConversationBySessionId,
): Promise<BotSelfUpdate | string> {
  if (!available) return update
  const bot = await load(sessionId)

  if (changes(update.instructions, bot?.instructions)) return SCREEN_ONLY
  if (changes(update.title, bot?.title) || changes(update.avatar, bot?.avatar)) return NEEDS_CARD

  return update.botOnboarding
    ? { instructions: update.instructions, botOnboarding: update.botOnboarding }
    : {}
}

/** With chat settings on, a Bot's name is a setting: renaming a Bot, or its chat, needs the card. */
export async function heldRename(
  sessionId: string,
  userId: string,
  available = chatSettingsAvailable(),
  load: Load = getConversationBySessionId,
): Promise<string | null> {
  if (!available) return null
  const target = await load(sessionId)

  return target?.userId === userId && (target.avatar || isBotChat(target))
    ? RENAME_NEEDS_CARD
    : null
}
