// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Skyberga's own chat, one per person, team and computer. Only the server sets the marker, on
// insert. The chat is in no list and in no search, so nothing in it may wait on a card.
import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'

/** Every conversation but Skyberga's own, as a Mongo filter. */
export const NOT_SKYBERGA_CHAT = { skybergaChat: { $exists: false } } as const

export type SkybergaChat = { userId: string; teamId: string; deviceId: string }

export const isSkybergaChat = (
  conversation: { skybergaChat?: unknown } | null | undefined,
): boolean => conversation?.skybergaChat !== undefined

export async function skybergaChatOf(sessionId: string): Promise<SkybergaChat | null> {
  if (!config.mexericaSkyberga.enabled) return null
  let conversations

  try {
    conversations = agentConversations()
  } catch {
    // No database yet: no conversation can be read either.
    return null
  }
  const row = await conversations.findOne(
    { sessionId, skybergaChat: { $exists: true } },
    { projection: { userId: 1, teamId: 1, skybergaChat: 1 } },
  )

  return row?.teamId && row.skybergaChat
    ? { userId: row.userId, teamId: row.teamId, deviceId: row.skybergaChat.deviceId }
    : null
}
