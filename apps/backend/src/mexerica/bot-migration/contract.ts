import { z } from 'zod'

import { isValidCronExpression } from '@/lib/cron'

import type { BotBundle } from '@/lib/agent/bot-import/manifest'

// The desktop projects only selected, portable fields. An old server rejects the new
// discriminator instead of installing a migration with legacy Bot permissions.
export const migrationSource = z.strictObject({
  application: z.literal('mexerica-migration'),
  origin: z.enum(['openbot', 'grok-bot']),
})

export const isMigration = (bundle: BotBundle) => bundle.source.application === 'mexerica-migration'

export function validMigration(bundle: BotBundle) {
  if (bundle.bots.some((bot) => bot.greeting !== undefined)) return false
  // Legacy group summaries are copied to every member's private memory. Never widen
  // the audience of a fact that was scoped to an external group.
  if (bundle.chats.some((chat) => chat.memories.length)) return false

  return [...bundle.bots, ...bundle.chats].every((item) =>
    item.schedules.every(
      ({ schedule, requestedEnabled }) =>
        !requestedEnabled && schedule.kind === 'cron' && isValidCronExpression(schedule.expression),
    ),
  )
}
