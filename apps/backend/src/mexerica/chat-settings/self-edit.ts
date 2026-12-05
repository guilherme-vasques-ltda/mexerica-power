import { getConversationBySessionId } from '@/lib/agent/db'

import { chatSettingsAvailable } from './catalog'

import type { AgentConversation } from '@/lib/agent/db'

type Load = (sessionId: string) => Promise<AgentConversation | null>

const NEEDS_CARD =
  'Changing your name or face needs the approval of the person you work for: propose it with mexerica_settings_propose (setting `bot.name` or `bot.avatar`) and they decide in a card.'
const SCREEN_ONLY =
  'Your standing instructions are changed by the person you work for in Bot details: tell them what to write there.'

const changes = (field: string | undefined, now: string | undefined) =>
  field !== undefined && field !== (now ?? '').trim()

/**
 * With chat settings on, a Bot no longer changes its own name, face or instructions by itself:
 * the name and face go through the authorization card, the instructions through Bot details.
 * Passing a field with its current value is not a change, so finishing setup still works.
 */
export async function heldSelfEdit(
  sessionId: string,
  edit: { name?: string; avatar?: string; instructions?: string },
  available = chatSettingsAvailable(),
  load: Load = getConversationBySessionId,
): Promise<string | null> {
  if (!available) return null
  const bot = await load(sessionId)

  if (changes(edit.instructions, bot?.instructions)) return SCREEN_ONLY
  if (changes(edit.name, bot?.title) || changes(edit.avatar, bot?.avatar)) return NEEDS_CARD

  return null
}

/** With chat settings on, a Bot's name is a setting: renaming a Bot needs the card too. */
export async function heldRename(
  sessionId: string,
  userId: string,
  available = chatSettingsAvailable(),
  load: Load = getConversationBySessionId,
): Promise<string | null> {
  if (!available) return null
  const target = await load(sessionId)

  return target?.avatar && target.userId === userId
    ? "This conversation is a Bot, and its name is a setting: propose it with mexerica_settings_propose (setting `bot.name`) from that Bot's chat, and the person decides in a card."
    : null
}
