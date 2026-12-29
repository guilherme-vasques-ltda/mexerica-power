import { X } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import { PocketActions } from '../pocket/Pocket'
import { PocketCard } from '../pocket/PocketCard'
import { PocketError } from '../pocket/PocketFacts'
import { PocketLine } from '../pocket/PocketLine'

import type { MethodProposal } from '../../../shared/mexerica/method-proposal'

export type ProposalPhase = 'asking' | 'remembering' | 'dismissing' | 'failed' | 'remembered'

const confirmationHint = () =>
  t('The Bot only uses it after three confirmations and your approval in Methods.')

function RememberedLine({ onOpen, onClose }: { onOpen: () => void; onClose: () => void }) {
  return (
    <PocketLine
      end="done"
      action={
        <span className="flex shrink-0 items-center gap-1">
          <Button size="xs" variant="secondary" onClick={onOpen}>
            {t('See method')}
          </Button>
          <IconButton size="sm" label={t('Close')} icon={<X />} onClick={onClose} />
        </span>
      }
    >
      <span role="status">
        <span className="font-semibold text-primary">{t('Remembered')}</span> · {confirmationHint()}
      </span>
    </PocketLine>
  )
}

/** "Keep this way of working?" above the message box, with the rules as the Bot wrote them. */
export function MethodProposalLine({
  proposal,
  phase,
  onAnswer,
  onOpen,
  onClose,
}: {
  proposal: MethodProposal
  phase: ProposalPhase
  onAnswer: (accept: boolean) => void
  onOpen: () => void
  onClose: () => void
}) {
  if (phase === 'remembered') return <RememberedLine {...{ onOpen, onClose }} />
  const busy = phase === 'remembering' || phase === 'dismissing'

  return (
    <PocketCard
      data-method-proposal=""
      className="mb-2"
      title={t('Keep this way of working?')}
      why={
        <>
          <span dir="auto" className="block font-semibold text-main">
            {proposal.title}
          </span>
          <span dir="auto" className="block">
            {proposal.summary}
          </span>
        </>
      }
      note={confirmationHint()}
    >
      {proposal.revision > 1 && (
        <p className="mb-2 text-[12.5px] text-status-warning">
          {t('The Bot changed this suggestion. Check the rules before you answer.')}
        </p>
      )}
      <details key={proposal.revision} open className="text-[13px] text-main">
        <summary className="w-fit cursor-pointer select-none text-[12px] font-medium text-secondary">
          {t('Rules ({count})', { count: proposal.rules.length })}
        </summary>
        <ul className="mt-1 max-h-48 list-disc space-y-1 overflow-y-auto ps-4 scrollbar-thin selectable">
          {proposal.rules.map((rule) => (
            <li key={rule} dir="auto" className="break-words">
              {rule}
            </li>
          ))}
        </ul>
      </details>
      <PocketActions>
        <Button size="sm" disabled={busy} onClick={() => onAnswer(true)}>
          {phase === 'remembering'
            ? t('Remembering…')
            : phase === 'failed'
              ? t('Try again')
              : t('Remember')}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => onAnswer(false)}>
          {t('No')}
        </Button>
      </PocketActions>
      {phase === 'failed' && (
        <PocketError>{t('Could not confirm that it was remembered.')}</PocketError>
      )}
    </PocketCard>
  )
}
