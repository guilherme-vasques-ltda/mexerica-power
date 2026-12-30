import { CircleAlert } from 'lucide-react'

import { t } from '../../i18n'

import { stepLabel, stepReason, stepTone } from './labels'
import { OutcomeDetails } from './OutcomeDetails'
import { StatusIcon } from './StatusIcon'
import { StepWait } from './StepWait'
import { UntilDetails } from './UntilDetails'

import type { ReactNode } from 'react'
import type { BergaStep } from './step-types'

export function RequestStepRow({
  step,
  index,
  steps,
  botName,
  onOpenSession,
  focusable,
  onFocusDependency,
  action,
}: {
  step: BergaStep
  index: number
  steps: BergaStep[]
  botName: (id: string) => string | undefined
  onOpenSession?: (id: string) => void
  focusable: boolean
  action?: ReactNode
  onFocusDependency?: (index: number) => void
}) {
  const { sessionId } = step
  const bot = botName(step.botId)
  const reason = stepReason(step)

  return (
    <li
      data-request-step={step.index}
      data-berga-focus-step={focusable ? index : undefined}
      tabIndex={focusable || step.index !== undefined ? -1 : undefined}
      className="flex gap-3 rounded-md py-4 first:pt-0 last:pb-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
    >
      <StatusIcon
        status={step.status}
        outcome={step.outcome?.kind}
        label={stepLabel(step)}
        className="mt-0.5"
        labelled
      />
      <div className="min-w-0 flex-1 text-[13px]">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <p className="text-[14px] font-semibold text-primary">{step.title || t('Untitled')}</p>
          {sessionId && onOpenSession && (
            <button
              type="button"
              onClick={() => onOpenSession(sessionId)}
              className="-me-1.5 shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-[12px] font-medium text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-line-focus"
            >
              {t('Open conversation')}
            </button>
          )}
        </div>
        <p className="mt-0.5 text-[12.5px]">
          <span className={`font-medium ${stepTone(step)}`}>{stepLabel(step)}</span>
          {bot && <span className="text-secondary"> · {t('Bot {name}', { name: bot })}</span>}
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
        {step.routingReason && <p className="mt-0.5 text-secondary">{step.routingReason}</p>}
        {step.summary && !step.outcome && (
          <p className="mt-1 whitespace-pre-wrap break-words text-primary">{step.summary}</p>
        )}
        {step.outcome && <OutcomeDetails outcome={step.outcome} />}
        {!reason && <StepWait step={step} steps={steps} onFocusDependency={onFocusDependency} />}
        {reason && <p className="mt-0.5 text-secondary">{reason}</p>}
        {step.until && <UntilDetails until={step.until} />}
        {action}
        {step.held && (
          <p className="mt-1 flex items-start gap-1.5 text-[12px] text-secondary">
            <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-status-attention" />
            <span>
              {t('A newer reply arrived after the outcome. Open the conversation to review it.')}
            </span>
          </p>
        )}
      </div>
    </li>
  )
}
