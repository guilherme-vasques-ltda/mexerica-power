import { Lock } from 'lucide-react'
import { useState } from 'react'

import { SummarySection } from '../../components/agent/summary/SummarySection'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { ReadFailed } from '../whatsapp/ReadFailed'
import { SwitchRow } from '../whatsapp/WhatsappTranscription'

import { reservedText } from './texts'
import { useReserved, useReservedChange, useReservedOffer } from './use-reserved-bots'

/**
 * The Bot's "Reserved" card, for its owner only and only where the server announces it; an older
 * server, a 404 on this Bot or someone else's Bot shows nothing. A Bot that already exists cannot be
 * made reserved: that is only done when a Bot is created, so it shows an explanation and no switch.
 * Releasing a reserved Bot asks first, and nothing is deleted.
 */
export function ReservedSection({
  teamId,
  bot,
  owned,
}: {
  teamId: string
  bot: string
  owned: boolean
}) {
  const offered = useReservedOffer(owned)
  const read = useReserved(teamId, bot, owned && offered)
  const change = useReservedChange(teamId, bot)
  const [asking, setAsking] = useState(false)
  const reserved = read.data

  if (!owned || !offered || (reserved === undefined && !read.isError) || reserved === null)
    return null

  return (
    <SummarySection title={reservedText.title()}>
      {reserved === undefined ? (
        <ReadFailed text={reservedText.readFailed()} onRetry={() => void read.refetch()} />
      ) : (
        <div className="space-y-3">
          {reserved ? (
            <SwitchRow
              label={reservedText.label()}
              hint={reservedText.hint()}
              checked
              disabled={change.isPending}
              onChange={() => setAsking(true)}
            />
          ) : (
            <p className="text-sm text-secondary">{reservedText.creationOnly()}</p>
          )}
          {reserved && (
            <p className="flex items-start gap-1.5 text-xs text-secondary">
              <Lock aria-hidden className="mt-0.5 size-3 shrink-0" />
              <span>{reservedText.sharing()}</span>
            </p>
          )}
          <p className="text-xs text-tertiary">{reservedText.limit()}</p>
        </div>
      )}
      <ConfirmDialog
        open={asking}
        title={reservedText.releaseTitle()}
        description={reservedText.releaseBody()}
        confirmLabel={reservedText.release()}
        onClose={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false)
          change.mutate(true)
        }}
      />
    </SummarySection>
  )
}
