import { noticeChannelId } from '@/lib/agent/db/channel-notes'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

/** A reminder's sender: its turn's end is checked again, so a Bot that stays silent is reminded until the cap. */
export const REMINDER_SENDER_PREFIX = 'nuphos:channel-reminder:'

/** The chat whose notice or reminder a message is. */
export const wokenBy = (m: {
  source?: string
  metadata?: NonNullable<PendingUserMessage['metadata']>
}) => {
  const id = m.metadata?.sender?.id

  if (m.source !== 'agent.resource') return undefined

  return id?.startsWith(REMINDER_SENDER_PREFIX)
    ? id.slice(REMINDER_SENDER_PREFIX.length)
    : noticeChannelId(id)
}
