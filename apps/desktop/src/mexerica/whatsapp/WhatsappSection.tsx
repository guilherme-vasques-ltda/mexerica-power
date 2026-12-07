import { AlertTriangle, MessageCircle, MessagesSquare } from 'lucide-react'
import { useState } from 'react'

import { SummaryRow } from '../../components/agent/summary/ChatSummaryRows'
import { SummarySection } from '../../components/agent/summary/SummarySection'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'

import { refusalText, stateText, waText } from './texts'
import { useWhatsappCapabilities, useWhatsappContacts, useWhatsappNumber } from './use-whatsapp'
import { WhatsappConversations } from './WhatsappConversations'
import { WhatsappMedia } from './WhatsappMedia'
import { WhatsappView } from './WhatsappView'

import type { WhatsappNumber } from './contract'

type Tab = 'conversations' | 'media'

/**
 * "Conversations": the bot's WhatsApp chats in a large read-only screen, with the unread count,
 * and beside them its saved media when the server keeps them in the bot's storage.
 */
function ConversationsRow({
  teamId,
  bot,
  number,
  mediaStored,
}: {
  teamId: string
  bot: string
  number: WhatsappNumber
  mediaStored: boolean
}) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<Tab>('conversations')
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
        {open && mediaStored && (
          <div className="flex gap-1 border-b border-line-control px-3 pb-2" role="tablist">
            {(['conversations', 'media'] as const).map((name) => (
              <Button
                key={name}
                size="xs"
                role="tab"
                variant={tab === name ? 'secondary' : 'ghost'}
                aria-selected={tab === name}
                onClick={() => setTab(name)}
              >
                {name === 'conversations' ? waText.conversations() : waText.mediaTab()}
              </Button>
            ))}
          </div>
        )}
        {open && mediaStored && tab === 'media' ? (
          <WhatsappMedia teamId={teamId} bot={bot} />
        ) : (
          open && (
            <WhatsappConversations
              teamId={teamId}
              bot={bot}
              connected={number.state === 'connected'}
            />
          )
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
        <ConversationsRow
          teamId={teamId}
          bot={bot}
          number={number}
          mediaStored={capabilities.mediaStored}
        />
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
