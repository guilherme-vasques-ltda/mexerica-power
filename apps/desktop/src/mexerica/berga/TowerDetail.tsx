import { CircleAlert, MessageSquare } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { requestMeta, requestRowLabel, stepLabel, stepReason, stepTone } from './labels'
import { OutcomeDetails } from './OutcomeDetails'
import { PauseStatus, RequestActions } from './RequestActions'
import { StepWait } from './StepWait'
import { StatusIcon } from './StatusIcon'
import { useStepAdjustment } from './useStepAdjustment'
import { requestDisplayStatus } from './tower-model'
import { DetailHeader } from './TowerDetailHeader'
import { UntilDetails } from './UntilDetails'

import type { OpenAdjustmentDraft } from './useStepAdjustment'
import type { BergaRequest } from './contract'
import type { ReactNode } from 'react'

type Common = {
  botName: (botId: string) => string | undefined
  onClose: () => void
  onOpenSession: (sessionId: string) => void
  onAskBerga: () => void
}

export function RequestDetail({
  request,
  teamId,
  userId,
  refresh,
  onOpenAdjustment,
  renderQuestion,
  ...common
}: Omit<Common, 'onAskBerga'> & {
  request: BergaRequest
  teamId: string
  userId: string
  refresh: () => Promise<unknown>
  onAskBerga?: Common['onAskBerga']
  onOpenAdjustment?: OpenAdjustmentDraft
  renderQuestion?: (sessionId: string) => ReactNode
}) {
  const adjustment = useStepAdjustment(teamId, userId, request, onOpenAdjustment)

  return (
    <article aria-labelledby="berga-detail-title" className="flex flex-col gap-6">
      <DetailHeader
        status={requestDisplayStatus(request)}
        label={requestRowLabel(request)}
        title={request.title || t('Untitled')}
        meta={requestMeta(request)}
        actions={
          <>
            {request.originSessionId && (
              <Button size="sm" onClick={() => common.onOpenSession(request.originSessionId)}>
                {t('Open origin conversation')}
              </Button>
            )}
            {common.onAskBerga && (
              <Button size="sm" variant="ghost" onClick={common.onAskBerga}>
                <MessageSquare aria-hidden className="size-3.5" />
                {t('Ask Berga')}
              </Button>
            )}
            <RequestActions
              key={`${teamId}:${request.id}:${String(request.pause?.revision)}`}
              teamId={teamId}
              request={request}
              refresh={refresh}
            />
          </>
        }
        onClose={common.onClose}
      />
      <PauseStatus request={request} />
      <section aria-labelledby="berga-detail-steps">
        <h3 id="berga-detail-steps" className="text-[13px] font-semibold text-primary">
          {t('Steps')}
        </h3>
        {adjustment.failed && (
          <Button size="sm" variant="ghost" onClick={adjustment.retry}>
            {t('Retry')}
          </Button>
        )}
        <ol className="mt-3 flex flex-col divide-y divide-line-control/60">
          {request.steps.map((step, index) => {
            const { sessionId } = step
            const bot = common.botName(step.botId)

            return (
              <li
                key={`${String(index)}-${step.sessionId ?? step.title}`}
                data-request-step={step.index}
                tabIndex={step.index === undefined ? undefined : -1}
                className="flex gap-3 py-4 first:pt-0 last:pb-0"
              >
                <StatusIcon
                  status={step.status}
                  outcome={step.outcome?.kind}
                  label={stepLabel(step)}
                  className="mt-0.5"
                  labelled
                />
                <div className="min-w-0 flex-1 text-[13px]">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-[14px] font-semibold text-primary">
                      {step.title || t('Untitled')}
                    </p>
                    {sessionId && (
                      <button
                        type="button"
                        onClick={() => common.onOpenSession(sessionId)}
                        className="-mr-1.5 shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-[12px] font-medium text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-line-focus"
                      >
                        {t('Open conversation')}
                      </button>
                    )}
                  </div>
                  <p className="mt-0.5 text-[12.5px]">
                    <span className={`font-medium ${stepTone(step)}`}>{stepLabel(step)}</span>
                    {bot && (
                      <span className="text-secondary"> · {t('Bot {name}', { name: bot })}</span>
                    )}
                  </p>
                  {step.reviewer && (
                    <div className="mt-1 break-words text-[12.5px] text-secondary">
                      <p>
                        {t('Requested reviewer')} <bdi>{step.reviewer.requestedModel}</bdi>
                      </p>
                      {step.reviewer.confirmedModel ? (
                        <p>
                          {t('Confirmed reviewer')} <bdi>{step.reviewer.confirmedModel}</bdi>
                        </p>
                      ) : (
                        <p>{t('Reviewer not confirmed')}</p>
                      )}
                    </div>
                  )}
                  {step.routingReason && (
                    <p className="mt-0.5 text-secondary">{step.routingReason}</p>
                  )}
                  {step.summary && !step.outcome && (
                    <p className="mt-1 whitespace-pre-wrap break-words text-primary">
                      {step.summary}
                    </p>
                  )}
                  {step.outcome && <OutcomeDetails outcome={step.outcome} />}
                  {!stepReason(step) && <StepWait step={step} steps={request.steps} />}
                  {stepReason(step) && <p className="mt-0.5 text-secondary">{stepReason(step)}</p>}
                  {step.until && <UntilDetails until={step.until} />}
                  {adjustment.canOpen(step) && (
                    <Button
                      className="mt-2"
                      variant="secondary"
                      size="sm"
                      disabled={adjustment.pending}
                      onClick={() => adjustment.open(step)}
                    >
                      {t('Request adjustment')}
                    </Button>
                  )}
                  {step.sessionId &&
                    step.status === 'attention' &&
                    renderQuestion?.(step.sessionId)}
                  {step.held && (
                    <p className="mt-1 flex items-start gap-1.5 text-[12px] text-secondary">
                      <CircleAlert
                        aria-hidden
                        className="mt-0.5 size-3.5 shrink-0 text-status-attention"
                      />
                      <span>
                        {t(
                          'A newer reply arrived after the outcome. Open the conversation to review it.',
                        )}
                      </span>
                    </p>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      </section>
    </article>
  )
}
