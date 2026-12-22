import { X } from 'lucide-react'
import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import type { MethodProposal } from '../../../shared/mexerica/method-proposal'

export type ProposalPhase = 'asking' | 'remembering' | 'dismissing' | 'failed' | 'remembered'

const CARD = 'mb-2 rounded-xl border border-line-control bg-surface-raised px-3 py-2'

const confirmationHint = () =>
  t('The Bot only uses it after three confirmations and your approval in Methods.')

function RememberedLine({ onOpen, onClose }: { onOpen: () => void; onClose: () => void }) {
  return (
    <div className={`${CARD} flex flex-wrap items-center gap-x-2 gap-y-1`}>
      <p role="status" className="min-w-0 flex-1 basis-52 text-[12px] text-secondary">
        <span className="font-semibold text-primary">{t('Remembered')}</span> · {confirmationHint()}
      </p>
      <span className="ms-auto flex shrink-0 items-center gap-1">
        <Button size="xs" variant="secondary" onClick={onOpen}>
          {t('See method')}
        </Button>
        <IconButton size="sm" label={t('Close')} icon={<X />} onClick={onClose} />
      </span>
    </div>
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
  const nameId = useId()

  if (phase === 'remembered') return <RememberedLine {...{ onOpen, onClose }} />
  const busy = phase === 'remembering' || phase === 'dismissing'

  return (
    <section aria-labelledby={nameId} data-method-proposal="" className={CARD}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
        <div className="min-w-0 flex-1 basis-52">
          <p id={nameId} className="text-[12px] text-secondary">
            {t('Keep this way of working?')}
          </p>
          <p dir="auto" className="break-words text-[13px] font-semibold text-primary">
            {proposal.title}
          </p>
          <p dir="auto" className="break-words text-[12px] text-secondary">
            {proposal.summary}
          </p>
          {proposal.revision > 1 && (
            <p className="text-[12px] text-status-warning">
              {t('The Bot changed this suggestion. Check the rules before you answer.')}
            </p>
          )}
        </div>
        <div className="ms-auto flex shrink-0 items-center gap-1.5">
          <Button size="xs" disabled={busy} onClick={() => onAnswer(true)}>
            {phase === 'remembering'
              ? t('Remembering…')
              : phase === 'failed'
                ? t('Try again')
                : t('Remember')}
          </Button>
          <Button size="xs" variant="ghost" disabled={busy} onClick={() => onAnswer(false)}>
            {t('No')}
          </Button>
        </div>
      </div>
      {phase === 'failed' && (
        <p role="alert" className="mt-1 text-[12px] text-status-danger">
          {t('Could not confirm that it was remembered.')}
        </p>
      )}
      <details key={proposal.revision} open className="mt-1 text-[12px] text-secondary">
        <summary className="w-fit cursor-pointer select-none font-medium text-tertiary hover:text-secondary">
          {t('Rules ({count})', { count: proposal.rules.length })}
        </summary>
        <ul className="mt-1 max-h-48 space-y-1 overflow-y-auto rounded-lg border border-line-control bg-surface-muted px-3 py-2 scrollbar-thin selectable">
          {proposal.rules.map((rule) => (
            <li key={rule} dir="auto" className="break-words">
              {rule}
            </li>
          ))}
        </ul>
        <p className="mt-1 text-tertiary">{confirmationHint()}</p>
      </details>
    </section>
  )
}
