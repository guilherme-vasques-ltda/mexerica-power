import { bool } from '@/config/env'
import { AppError } from '@/lib/errors'

/**
 * Public Bots (teammates finding a person's Bot and bringing it into chats without its owner)
 * stay off until the owner decides on privacy (MEP-207). Off, no Bot is made public, and one
 * marked public earlier is treated as private: only its owner adds it and it is not listed.
 */
export const publicBotsEnabled = () => bool('MEXERICA_PUBLIC_BOTS', false)

export const isPublicBot = (bot: { public?: boolean }) =>
  Boolean(bot.public) && publicBotsEnabled()

export function assertPublicBotsAllowed(value: boolean) {
  if (value && !publicBotsEnabled())
    throw new AppError(403, 'public_bots_disabled', 'Public Bots are turned off on this server')
}
