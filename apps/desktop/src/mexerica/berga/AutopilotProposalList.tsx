// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { AutopilotProposalCard } from './AutopilotProposalCard'

import type { AutopilotProposal } from './contract'

type Props = {
  teamId: string
  userId: string
  isPending: boolean
  isError: boolean
  hasData: boolean
  proposals: AutopilotProposal[]
  assistedEnabled: boolean
  autonomousActive: boolean
  onStatus: (message: string) => void
  onRetry: () => void
  onOpenSession: (sessionId: string) => void
}

export function AutopilotProposalList(props: Props) {
  const { isPending, isError, hasData, proposals, onRetry } = props

  if (isPending && !hasData) {
    return (
      <p role="status" className="text-[12.5px] text-secondary">
        {t('Loading…')}
      </p>
    )
  }
  if (isError && !hasData) {
    return (
      <div className="flex items-center gap-2 text-[12.5px] text-secondary">
        <span>{t('Could not load stalled tasks.')}</span>
        <Button size="xs" variant="secondary" onClick={onRetry}>
          {t('Retry')}
        </Button>
      </div>
    )
  }

  return (
    <>
      {isError && (
        <div className="flex items-center gap-2 text-xs text-secondary">
          <span>{t('Showing previous results · could not refresh.')}</span>
          <Button size="xs" variant="secondary" onClick={onRetry}>
            {t('Retry')}
          </Button>
        </div>
      )}
      {proposals.length === 0 ? (
        <p className="text-[12.5px] text-secondary">
          {props.autonomousActive
            ? t(
                'No proposals waiting for review. Bounded automatic replies are on for safe continuations and retries.',
              )
            : t(
                'Run a manual check to spot private tasks that stopped waiting on you. Nothing is sent automatically.',
              )}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {proposals.map((proposal) => (
            <AutopilotProposalCard
              key={proposal.id}
              proposal={proposal}
              teamId={props.teamId}
              userId={props.userId}
              assistedEnabled={props.assistedEnabled}
              onStatus={props.onStatus}
              onOpenSession={props.onOpenSession}
            />
          ))}
        </ul>
      )}
    </>
  )
}
