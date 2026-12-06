import { config } from '@/config'
import { AppError } from '@/lib/errors'

/**
 * Public Bots (teammates finding a person's Bot and bringing it into chats without its owner)
 * stay off until the owner decides on privacy (MEP-207). Off, no Bot is made public, and one
 * marked public earlier is treated as private: only its owner adds it and it is not listed.
 */
export const publicBotsEnabled = () => config.mexericaPublicBots.enabled

export const isPublicBot = (bot: { public?: boolean }) => Boolean(bot.public) && publicBotsEnabled()

export function assertPublicBotsOn() {
  if (!publicBotsEnabled())
    throw new AppError(403, 'public_bots_disabled', 'Public Bots are turned off on this server')
}

export function assertPublicBotsAllowed(value: boolean) {
  if (value) assertPublicBotsOn()
}
