import { CircleAlert } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { stepLabel, stepReason, stepTone } from './labels'
import { OutcomeDetails } from './OutcomeDetails'
import { StatusIcon } from './StatusIcon'
import { StepWait } from './StepWait'
import { UntilDetails } from './UntilDetails'
import { useStepAdjustment } from './useStepAdjustment'

import type { BergaRequest } from './contract'
import type { OpenAdjustmentDraft } from './useStepAdjustment'

export function RequestSteps({
  request,
  teamId,
  userId,
  botName,
  onOpenSession,
  onOpenAdjustment,
}: {
  request: BergaRequest
  teamId: string
  userId: string
  botName: (id: string) => string | undefined
  onOpenSession: (id: string) => void
  onOpenAdjustment?: OpenAdjustmentDraft
}) {
  const adjustment = useStepAdjustment(teamId, userId, request, onOpenAdjustment)

  return (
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
          const bot = botName(step.botId)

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
                      onClick={() => onOpenSession(sessionId)}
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
  )
}
