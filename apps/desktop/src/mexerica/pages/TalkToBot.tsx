import { MessageCircle } from 'lucide-react'
import { useState } from 'react'

import { openBotChannel } from '../../components/channels/botChannel'
import { seedChannelComposer } from '../../components/channels/channelSeed'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { setSidebarMode } from '../../components/sidebar/sidebarModeStore'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { useOwnBots } from '../connector-accounts/use-own-bots'

import { OtherBotDialog } from './OtherBotDialog'
import { refreshPages } from './refreshPages'

import type { PageOrigin } from '../../../shared/mexerica/pages'

/** Opens a chat, in the team it belongs to. */
export type OpenConversation = (sessionId: string, teamId?: string) => void

/**
 * Opens the chat of the Bot that made a page with the newest version from its Drive attached and
 * the page named in the composer, after what was already written. Nothing is sent. When that Bot
 * is archived, the person chooses another of theirs, which keeps the page from then on.
 */
export function TalkToBot({
  title,
  origin,
  fileId,
  canHand,
  onOpenConversation,
}: {
  title: string
  origin: PageOrigin
  /** The newest version in the Drive. */
  fileId: string
  /** The server can hand the page to another Bot. */
  canHand: boolean
  onOpenConversation: OpenConversation
}) {
  const [opening, setOpening] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const { teamId, botId, artifactId } = origin
  const listed = useAgentSessions(teamId).data !== undefined
  const bots = useOwnBots(teamId)
  const bot = bots.find((row) => row.sessionId === botId)

  if (!bot && !(canHand && listed && bots.length)) return null
  const attach = async (toBot: string, page: { artifactId: string; fileId: string }) => {
    const bytes = await window.api.mexericaBotStorageBytes(teamId, toBot, page.fileId)

    if (!bytes) throw new Error('The file is not in the Drive')
    const filePaths = await window.api.savePastedAttachments({
      files: [
        {
          name: `${page.artifactId}.html`,
          type: 'text/html',
          bytes: new Uint8Array(bytes).buffer,
        },
      ],
    })

    openBotChannel(teamId, toBot, (key) => {
      const chatId = key.replace(/^agent-session:/u, '')

      seedChannelComposer(
        chatId,
        t('About the page “{title}” ({id}): ', { title, id: page.artifactId }),
        { append: true, filePaths },
      )
      setSidebarMode(teamId, 0)
      onOpenConversation(chatId, teamId)
    })
  }
  const run = async (work: () => Promise<void>) => {
    setOpening(true)
    try {
      await work()
    } catch (error) {
      toast.apiError(t('Could not get the page from the Bot’s Drive'), error, {
        fallback: t('Try again.'),
      })
    } finally {
      setOpening(false)
    }
  }
  const hand = (toBot: string) =>
    run(async () => {
      const page = await window.api.mexericaBotStorage(teamId, botId, {
        kind: 'handPage',
        artifactId,
        botId: toBot,
      })

      setChoosing(false)
      try {
        await attach(toBot, page)
      } finally {
        await refreshPages()
      }
    })
  const talk = () => run(() => attach(botId, { artifactId, fileId }))

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        disabled={opening}
        onClick={() => (bot ? void talk() : setChoosing(true))}
      >
        <MessageCircle aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
        <span className="max-w-40 truncate">
          {bot
            ? t('Talk to {name}', { name: bot.title || t('Bot|deviceApps') })
            : t('Choose a Bot')}
        </span>
      </Button>
      {choosing && (
        <OtherBotDialog
          title={title}
          bots={bots}
          sending={opening}
          onChoose={(toBot) => void hand(toBot)}
          onClose={() => setChoosing(false)}
        />
      )}
    </>
  )
}
