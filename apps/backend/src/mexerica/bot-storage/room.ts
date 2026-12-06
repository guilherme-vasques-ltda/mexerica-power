// Whether a bot's space takes a new file of a known size now, asked before its bytes are fetched.
import { fileByteLimit } from '@/mexerica/transcription/bridge-media'

import { botSpace, now, providerFor } from './files'
import { counts, userUsage } from './quota'

import type { BotStorageContext } from './files'
import type { WhatsappNumber } from '@/mexerica/whatsapp/numbers'

/**
 * Whether the announced size is one this storage takes, fits the payer's room, and the space's
 * place answers; asked before the bridge fetches the media, so a no leaves it with the bridge for
 * the transcription to take.
 */
export async function roomFor(
  ctx: BotStorageContext,
  number: Pick<WhatsappNumber, 'teamId' | 'botId' | 'ownerId'>,
  bytes: number,
) {
  if (!Number.isSafeInteger(bytes) || bytes > fileByteLimit(ctx)) return false
  try {
    const space = await botSpace(
      { teamId: number.teamId, sessionId: number.botId, userId: number.ownerId },
      now(ctx),
    )
    const location = ctx.place ? await ctx.place(space) : space.location

    if (ctx.limit && counts(location)) {
      const room = await userUsage(space.payerUserId, await ctx.limit(space.payerUserId))

      if (room.freeBytes !== null && bytes > room.freeBytes) return false
    }
    await (await providerFor(ctx, location)).reachable?.()

    return true
  } catch {
    return false
  }
}
