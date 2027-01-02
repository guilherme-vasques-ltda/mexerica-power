import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { measuredCost } from '../../delegation-card/delegation'
import { approxUsd } from '../../voice/cost'
import { PauseStatus, RequestActions } from '../RequestActions'
import { useRequestStops } from '../useRequestStops'

import { ColumnSteps } from './ColumnSteps'

import type { BergaRequest } from '../contract'

/** An opened piece of work: a request's steps and what the person can do with it. */
export function EntryDetails({
  request,
  teamId,
  names,
  refresh,
  conversation,
  onOpenConversation,
}: {
  request: BergaRequest | undefined
  teamId: string
  names: ReadonlyMap<string, string>
  refresh: () => Promise<unknown>
  /** What "Open conversation" opens. */
  conversation: string
  onOpenConversation: ((sessionId: string) => void) | undefined
}) {
  const stops = useRequestStops(request, teamId, refresh)
  const cost = request && measuredCost(request)

  return (
    <>
      {request && (
        <ColumnSteps
          steps={request.steps}
          names={names}
          onOpen={onOpenConversation}
          stops={stops}
        />
      )}
      {request && <PauseStatus request={request} />}
      <div className="flex flex-wrap items-center gap-1.5 ps-4">
        {onOpenConversation && (
          <Button size="sm" variant="ghost" onClick={() => onOpenConversation(conversation)}>
            {t('Open conversation')}
          </Button>
        )}
        {request && (
          <RequestActions
            key={`${request.id}:${String(request.pause?.revision)}`}
            request={request}
            teamId={teamId}
            refresh={refresh}
          />
        )}
        {cost !== undefined && (
          <span className="ms-auto text-[12.5px] tabular-nums text-secondary">
            {approxUsd(cost)}
          </span>
        )}
      </div>
    </>
  )
}
