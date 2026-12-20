// Mexerica (MEP-1241): the card before each app Computer Use controls, kept only where it guards.
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'

import type { LocalRuntimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

/**
 * Whether the device's per-app card may be skipped: the person's own Bot, in a turn the person
 * is watching, on their own computer, which has "ask before each app" off. A guest, another
 * person's Bot and an automatic turn are still asked, and so is a computer whose app never
 * announced the switch (a team Box, the CLI, an app from before it).
 */
export async function ownBotSkipsAppCard(
  ctx: Pick<PreviewToolContext, 'userId' | 'conversationOwnerUserId' | 'turnOrigin' | 'turnHuman'>,
  ownerUserId: string,
  deviceId: string,
  store: Pick<LocalRuntimePresenceStore, 'get'> = runtimePresenceStore(),
): Promise<boolean> {
  if (ctx.userId !== ownerUserId) return false
  if ((ctx.conversationOwnerUserId ?? ctx.userId) !== ownerUserId) return false
  if (ctx.turnOrigin === 'trigger' || ctx.turnHuman !== true) return false
  const presence = await store.get(ownerUserId, deviceId).catch(() => null)

  return presence?.status?.computerPreferences?.askEachApp === false
}
