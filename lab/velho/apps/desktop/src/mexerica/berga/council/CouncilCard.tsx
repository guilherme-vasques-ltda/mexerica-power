import { Scale } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { locale, t } from '../../../i18n'

import { CouncilDecision } from '../decision/CouncilDecision'
import { CouncilDetails } from './CouncilDetails'
import { CouncilObservationDialog } from './CouncilObservationDialog'
import { CouncilPreviewDialog } from './CouncilPreviewDialog'
import { CouncilReviewDialog } from './CouncilReviewDialog'
import { councilAction, councilStage, councilStatus } from './labels'
import { canReviewCouncil, draftFromCouncil, isCouncilOpen } from './model'
import { useCouncilWrite } from './queries'

import type { CouncilControl, CouncilRequest } from '../../../../shared/mexerica/council'
import type { ReactNode } from 'react'

function timeOf(date: string) {
  const time = new Date(date)

  return Number.isFinite(time.getTime())
    ? new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(time)
    : '—'
}

function Progress({ request }: { request: CouncilRequest }) {
  return (
    <div className="grid gap-1 text-[12px] text-secondary">
      <p role="status" className="font-medium text-primary">
        {councilStatus(request.status)}
        {request.stage && isCouncilOpen(request.status) && ` · ${councilStage(request.stage)}`}
      </p>
      <p>
        {t('In this state since {time}', { time: timeOf(request.statusSince) })}
        {isCouncilOpen(request.status) && (
          <> · {t('Deadline {time}', { time: timeOf(request.deadlineAt) })}</>
        )}
      </p>
      <p>
        {t('{used} of {max} analyses used · Cost unavailable', {
          used: request.callsUsed,
          max: request.budget.maxCalls,
        })}
      </p>
      {request.sharedModel && <p>{t('The two independent reviews use the same model.')}</p>}
      {request.status === 'paused' && (
        <p>{t('New analyses are on hold. The deadline stays the same.')}</p>
      )}
      {request.interruptionUnconfirmed && (
        <p className="font-medium text-status-warning">
          {t('An analysis may still be running. Its interruption could not be confirmed.')}
        </p>
      )}
    </div>
  )
}

function ControlButtons({
  request,
  onAction,
  busy,
}: {
  request: CouncilRequest
  onAction: (action: CouncilControl) => void
  busy: boolean
}) {
  if (!isCouncilOpen(request.status)) return null
  const pause = request.status === 'queued' || request.status === 'running'
  const actions: CouncilControl[] =
    request.status === 'paused' ? ['resume'] : pause ? ['pause'] : []

  return [...actions, 'finish' as const, 'stop' as const].map((action) => (
    <Button
      size="sm"
      variant="secondary"
      key={action}
      disabled={busy}
      onClick={() => onAction(action)}
    >
      {councilAction(action)}
    </Button>
  ))
}

type CardProps = {
  teamId: string
  userId: string
  request: CouncilRequest
  onOpenOrigin?: () => void
  onPreparePlan?: (request: CouncilRequest) => void
  children?: ReactNode
}

export function CouncilCard({
  teamId,
  userId,
  request,
  onOpenOrigin,
  onPreparePlan,
  children,
}: CardProps) {
  const scope = { teamId, userId }
  const write = useCouncilWrite<CouncilRequest>(scope)
  const [dialog, setDialog] = useState<'revise' | 'review' | 'evidence'>()
  const [draft, setDraft] = useState(() => draftFromCouncil(request, locale))
  const [collapsed, setCollapsed] = useState(false)
  const awaiting = request.status === 'awaiting_evidence'
  const settled = !isCouncilOpen(request.status)
  const recommendation = request.result?.recommendation

  return (
    <article
      aria-label={t('Berga Council')}
      className="grid min-w-0 gap-3 rounded-xl bg-surface-raised p-4 text-primary"
      data-council-card={request.id}
    >
      <div className="flex min-w-0 flex-wrap items-start gap-2">
        <Scale aria-hidden className="mt-0.5 size-4 shrink-0 text-link" />
        <div className="min-w-0 flex-1 wrap-anywhere">
          <h3 className="text-[15px] font-semibold">{request.question}</h3>
          <Progress request={request} />
        </div>
      </div>
      {collapsed ? (
        <Button
          size="sm"
          variant="secondary"
          className="justify-self-start"
          onClick={() => setCollapsed(false)}
        >
          {t('View details')}
        </Button>
      ) : (
        <>
          {recommendation && (
            <div className="grid gap-1">
              <h4 className="text-[13px] font-semibold">{t('Council recommendation')}</h4>
              <p className="whitespace-pre-wrap wrap-anywhere text-[13px]">{recommendation}</p>
            </div>
          )}
          <CouncilDetails request={request} />
          <div className="flex flex-wrap gap-2">
            {awaiting && (
              <Button size="sm" disabled={write.isPending} onClick={() => setDialog('evidence')}>
                {t('Record evidence')}
              </Button>
            )}
            {settled && recommendation && onPreparePlan && (
              <Button size="sm" onClick={() => onPreparePlan(request)}>
                {t('Prepare a plan')}
              </Button>
            )}
            <ControlButtons
              request={request}
              busy={write.isPending}
              onAction={(action) =>
                write.mutate({ action, id: request.id, version: request.version })
              }
            />
            {canReviewCouncil(request) && (
              <Button size="sm" variant="secondary" onClick={() => setDialog('review')}>
                {t('What would change the choice?')}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={write.isPending}
              onClick={() => {
                setDraft(draftFromCouncil(request, locale))
                setDialog('revise')
              }}
            >
              {t('Revise question')}
            </Button>
            {onOpenOrigin && (
              <Button size="sm" variant="ghost" onClick={onOpenOrigin}>
                {t('Open origin conversation')}
              </Button>
            )}
            {settled && (
              <Button size="sm" variant="ghost" onClick={() => setCollapsed(true)}>
                {t('Decide later')}
              </Button>
            )}
          </div>
          {settled && (request.result || request.opinions.a || request.opinions.b) && (
            <CouncilDecision scope={scope} council={request} />
          )}
          {children}
        </>
      )}
      {dialog === 'revise' && (
        <CouncilPreviewDialog
          scope={scope}
          draft={draft}
          revision={{ id: request.id, version: request.version }}
          onDraft={setDraft}
          onClose={() => setDialog(undefined)}
          onConfirmed={() => setDialog(undefined)}
        />
      )}
      {dialog === 'review' && canReviewCouncil(request) && (
        <CouncilReviewDialog scope={scope} request={request} onClose={() => setDialog(undefined)} />
      )}
      {dialog === 'evidence' && awaiting && (
        <CouncilObservationDialog
          scope={scope}
          request={request}
          onClose={() => setDialog(undefined)}
        />
      )}
    </article>
  )
}
