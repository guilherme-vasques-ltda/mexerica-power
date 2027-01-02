import { AlertTriangle, MessageCircle, MessagesSquare } from 'lucide-react'

import { SummaryRow } from '../../components/agent/summary/ChatSummaryRows'
import { SummarySection } from '../../components/agent/summary/SummarySection'
import { useComponentInstalled } from '../plugins/use-plugin-components'

import { openWhatsappPane } from './pane-state'
import { refusalText, stateText, waText } from './texts'
import { useWhatsappCapabilities, useWhatsappContacts, useWhatsappNumber } from './use-whatsapp'

import type { PaneTab } from './pane-state'

/** "Conversations": opens the bot's WhatsApp chats beside its chat, with the unread count. */
function ConversationsRow({
  teamId,
  bot,
  onOpen,
}: {
  teamId: string
  bot: string
  onOpen: (tab: 'conversations') => void
}) {
  const pages = useWhatsappContacts(teamId, bot).data?.pages ?? []

  if (pages[0] === null) return null
  const unread = pages
    .flatMap((page) => page?.contacts ?? [])
    .reduce((sum, contact) => sum + contact.unread, 0)

  return (
    <SummaryRow
      icon={<MessagesSquare className="size-3.5" strokeWidth={1.8} />}
      label={waText.conversations()}
      note={unread ? waText.unreadCount(unread) : undefined}
      onClick={() => onOpen('conversations')}
    />
  )
}

/**
 * The Bot panel's "WhatsApp" entry, for the Bot's owner only, only once the WhatsApp plugin is
 * installed on this computer (Plugins page), and only on a server that announces WhatsApp by bot:
 * the plugin not installed, an old server, the area off, or someone else's Bot shows nothing.
 */
export function BotWhatsappSection({
  teamId,
  bot,
  owned,
  onShowChat,
}: {
  teamId: string
  bot: string
  owned: boolean
  /** Brings the Bot's chat to view, where the panel opens; absent when it already is. */
  onShowChat?: () => void
}) {
  const installed = useComponentInstalled('whatsapp-bridge')
  const capabilities = useWhatsappCapabilities()
  const number = useWhatsappNumber(teamId, bot, owned && installed && capabilities !== null).data

  if (!owned || !installed || !capabilities) return null
  const refusal = number?.turnRefusal
  const open = (tab: PaneTab) => {
    openWhatsappPane(bot, tab)
    onShowChat?.()
  }

  return (
    <SummarySection title={waText.title()}>
      <SummaryRow
        icon={<MessageCircle className="size-3.5" strokeWidth={1.8} />}
        label={waText.title()}
        note={number?.maskedNumber ?? (number ? stateText[number.state]() : undefined)}
        onClick={() => open('settings')}
      />
      {capabilities.contacts && number && number.state !== 'off' && (
        <ConversationsRow teamId={teamId} bot={bot} onOpen={open} />
      )}
      {refusal && (
        <SummaryRow
          icon={<AlertTriangle className="size-3.5 text-warning" strokeWidth={1.8} />}
          label={refusalText[refusal.reason]()}
          onClick={() => open('settings')}
        />
      )}
    </SummarySection>
  )
}
