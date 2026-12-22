import { config } from '@/config'
import { AppError } from '@/lib/errors'

/**
 * Public Bots (teammates finding a person's Bot and bringing it into chats without its owner)
 * are on unless the server turns them off (MEP-207). Off, no Bot is made public, and one marked
 * public earlier is treated as private: only its owner adds it and it is not listed.
 */
export const publicBotsEnabled = () => config.mexericaPublicBots.enabled

/** What the server announces, so an app offers public Bots only where they work. */
export const publicBotsCapabilities = () => (publicBotsEnabled() ? { publicBots: 1 as const } : {})

export const isPublicBot = (bot: { public?: boolean }) => Boolean(bot.public) && publicBotsEnabled()

export function assertPublicBotsOn() {
  if (!publicBotsEnabled())
    throw new AppError(403, 'public_bots_disabled', 'Public Bots are turned off on this server')
}

/** Only a person adds a teammate's Bot, in an app that first says its owner can read the chat. */
export const guestNoticeRequired = () =>
  new AppError(
    409,
    'guest_notice_required',
    'To add a teammate’s Bot, update the Mexerica app on your computer and add it there.',
  )

export function assertPublicBotsAllowed(value: boolean) {
  if (value) assertPublicBotsOn()
}
