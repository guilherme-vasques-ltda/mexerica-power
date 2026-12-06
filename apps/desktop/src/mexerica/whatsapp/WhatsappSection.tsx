import { AlertTriangle, MessageCircle, MessagesSquare } from 'lucide-react'
import { useState } from 'react'

import { SummaryRow } from '../../components/agent/summary/ChatSummaryRows'
import { SummarySection } from '../../components/agent/summary/SummarySection'
import { Modal } from '../../components/Modal'

import { refusalText, stateText, waText } from './texts'
import { useWhatsappCapabilities, useWhatsappContacts, useWhatsappNumber } from './use-whatsapp'
import { WhatsappConversations } from './WhatsappConversations'
import { WhatsappView } from './WhatsappView'

import type { WhatsappNumber } from './contract'

/** "Conversations": the bot's WhatsApp chats in a large read-only screen, with the unread count. */
function ConversationsRow({
  teamId,
  bot,
  number,
}: {
  teamId: string
  bot: string
  number: WhatsappNumber
}) {
  const [open, setOpen] = useState(false)
  const pages = useWhatsappContacts(teamId, bot).data?.pages ?? []

  if (pages[0] === null) return null
  const unread = pages
    .flatMap((page) => page?.contacts ?? [])
    .reduce((sum, contact) => sum + contact.unread, 0)

  return (
    <>
      <SummaryRow
        icon={<MessagesSquare className="size-3.5" strokeWidth={1.8} />}
        label={waText.conversations()}
        note={unread ? waText.unreadCount(unread) : undefined}
        onClick={() => setOpen(true)}
      />
      <Modal
        open={open}
        title={`${waText.title()} · ${waText.conversations()}`}
        width={960}
        onClose={() => setOpen(false)}
      >
        {open && (
          <WhatsappConversations
            teamId={teamId}
            bot={bot}
            connected={number.state === 'connected'}
          />
        )}
      </Modal>
    </>
  )
}

/**
 * The Bot panel's "WhatsApp" entry, for the Bot's owner only and only on a server that announces
 * WhatsApp by bot: an old server, the area off, or someone else's Bot shows nothing.
 */
export function BotWhatsappSection({
  teamId,
  bot,
  owned,
}: {
  teamId: string
  bot: string
  owned: boolean
}) {
  const capabilities = useWhatsappCapabilities()
  const number = useWhatsappNumber(teamId, bot, owned && capabilities !== null).data
  const [open, setOpen] = useState(false)

  if (!owned || !capabilities) return null
  const refusal = number?.turnRefusal

  return (
    <SummarySection title={waText.title()}>
      <SummaryRow
        icon={<MessageCircle className="size-3.5" strokeWidth={1.8} />}
        label={waText.title()}
        note={number?.maskedNumber ?? (number ? stateText[number.state]() : undefined)}
        onClick={() => setOpen(true)}
      />
      {capabilities.contacts && number && number.state !== 'off' && (
        <ConversationsRow teamId={teamId} bot={bot} number={number} />
      )}
      {refusal && (
        <SummaryRow
          icon={<AlertTriangle className="size-3.5 text-warning" strokeWidth={1.8} />}
          label={refusalText[refusal.reason]()}
          onClick={() => setOpen(true)}
        />
      )}
      <Modal open={open} title={waText.title()} width={520} onClose={() => setOpen(false)}>
        {open && <WhatsappView teamId={teamId} bot={bot} capabilities={capabilities} />}
      </Modal>
    </SummarySection>
  )
}
