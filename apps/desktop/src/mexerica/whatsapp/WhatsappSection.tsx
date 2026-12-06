import { AlertTriangle, MessageCircle } from 'lucide-react'
import { useState } from 'react'

import { SummaryRow } from '../../components/agent/summary/ChatSummaryRows'
import { SummarySection } from '../../components/agent/summary/SummarySection'
import { Modal } from '../../components/Modal'

import { refusalText, stateText, waText } from './texts'
import { useWhatsappCapabilities, useWhatsappNumber } from './use-whatsapp'
import { WhatsappView } from './WhatsappView'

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
