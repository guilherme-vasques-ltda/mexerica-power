import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { PauseStatus, RequestActions } from '../RequestActions'

import { ColumnSteps } from './ColumnSteps'

import type { BergaRequest } from '../contract'

/** An opened piece of work: a request's steps and what the person can do with it. */
export function EntryDetails({
  request,
  teamId,
  names,
  refresh,
  onOpenConversation,
}: {
  request: BergaRequest | undefined
  teamId: string
  names: ReadonlyMap<string, string>
  refresh: () => Promise<unknown>
  onOpenConversation: (() => void) | undefined
}) {
  return (
    <>
      {request && <ColumnSteps steps={request.steps} names={names} />}
      {request && <PauseStatus request={request} />}
      <div className="flex flex-wrap items-center gap-1.5 ps-4">
        {onOpenConversation && (
          <Button size="sm" variant="ghost" onClick={onOpenConversation}>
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
      </div>
    </>
  )
}
