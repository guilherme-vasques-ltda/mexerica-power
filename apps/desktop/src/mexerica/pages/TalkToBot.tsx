import { MessageCircle } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { useOwnBots } from '../connector-accounts/use-own-bots'

import { preparePageChat } from './preparePageChat'

import type { PageOrigin } from '../../../shared/mexerica/pages'

/** Opens a chat, in the team it belongs to. */
export type OpenConversation = (sessionId: string, teamId?: string) => void

/**
 * Opens the chat of the Bot that made a page with the newest version from its Drive attached and
 * the page named in the composer, after what was already written. Nothing is sent. Not shown when
 * the Bot is archived or gone.
 */
export function TalkToBot({
  title,
  origin,
  fileId,
  onOpenConversation,
}: {
  title: string
  origin: PageOrigin
  /** The newest version in the Drive. */
  fileId: string
  onOpenConversation: OpenConversation
}) {
  const [opening, setOpening] = useState(false)
  const { teamId, botId } = origin
  const bot = useOwnBots(teamId).find((row) => row.sessionId === botId)

  const user = useCurrentUser()

  if (!bot || !user) return null
  const name = bot.title || t('Bot|deviceApps')
  const talk = async () => {
    setOpening(true)
    try {
      const bytes = await window.api.mexericaBotStorageBytes(teamId, botId, fileId)

      if (!bytes) throw new Error('The file is not in the Drive')
      await preparePageChat(origin, title, bytes, onOpenConversation, user.id)
    } catch (error) {
      toast.apiError(t('Could not get the page from the Bot’s Drive'), error, {
        fallback: t('Try again.'),
      })
    } finally {
      setOpening(false)
    }
  }

  return (
    <Button variant="secondary" size="sm" disabled={opening} onClick={() => void talk()}>
      <MessageCircle aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
      <span className="max-w-40 truncate">{t('Talk to {name}', { name })}</span>
    </Button>
  )
}
