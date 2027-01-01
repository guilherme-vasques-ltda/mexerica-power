import clsx from 'clsx'

import { t } from '../../../i18n'
import { partStatusOf } from '../../delegation-card/delegation'
import { PART_STATUSES, wordTone } from '../../delegation-card/partStatusView'
import { stepReason } from '../labels'
import { StepWait } from '../StepWait'

import type { BergaStep } from '../step-types'
import type { RequestStops } from '../useRequestStops'

const ROW = 'flex min-w-0 flex-1 min-h-[29px] items-start gap-2.5 py-1'

/** A request's steps: each one's title, state and who and where; it opens its own conversation. */
export function ColumnSteps({
  steps,
  names,
  onOpen,
  stops,
}: {
  steps: readonly BergaStep[]
  names: ReadonlyMap<string, string>
  onOpen?: (sessionId: string) => void
  stops?: RequestStops
}) {
  // With one Agent the line above already names it.
  const several = new Set(steps.map((step) => step.botId).filter(Boolean)).size > 1

  return (
    <ol aria-label={t('Steps')} className="flex flex-col">
      {steps.map((step, index) => {
        const status = partStatusOf(step)
        const { Icon, tone, label } = PART_STATUSES[status]
        const reason = step.usageHeld
          ? t('Usage limit reached')
          : stepReason(step, names.get(step.botId))

        const whose = several && step.botId ? (names.get(step.botId) ?? t('Task')) : undefined
        const meta = [whose, step.project?.name].filter(Boolean).join(' · ')
        const { sessionId } = step
        const content = (
          <>
            <Icon
              aria-hidden
              className={clsx(
                'mt-0.5 size-4 shrink-0',
                tone,
                status === 'running' && 'motion-safe:animate-spin',
              )}
            />
            <span className="min-w-0 flex-1">
              <span
                className={clsx(
                  'block break-words leading-snug',
                  status === 'running' || status === 'waiting'
                    ? 'font-semibold text-primary'
                    : 'text-secondary',
                )}
              >
                {step.title || t('Untitled')}
              </span>
              {meta && <span className="block break-words text-[12px] text-secondary">{meta}</span>}
              {reason && (
                <span className="block break-words text-[12px] text-secondary">{reason}</span>
              )}
            </span>
            <span className={clsx('shrink-0 text-[12.5px]', wordTone(status))}>{label()}</span>
          </>
        )

        const action = stops?.button(step)

        return (
          <li
            key={`${String(index)}-${step.title}`}
            data-request-step={step.index}
            tabIndex={step.index === undefined ? undefined : -1}
            className="text-[13.5px]"
          >
            <div className="flex items-start gap-1">
              {sessionId && onOpen ? (
                <button
                  type="button"
                  onClick={() => onOpen(sessionId)}
                  className={clsx(
                    ROW,
                    'cursor-pointer rounded-md text-start outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus',
                  )}
                >
                  {content}
                </button>
              ) : (
                <div className={ROW}>{content}</div>
              )}
              {action !== undefined && <span className="flex w-6 shrink-0 pt-0.5">{action}</span>}
            </div>
            {!reason && <StepWait step={step} steps={steps} />}
            {step.recoveryAttempted && (
              <p className="text-[12px] text-secondary">
                {step.recoveryResponded
                  ? t('Agent responded to the automatic recovery.')
                  : t('Automatic recovery started. Work resumption is unconfirmed.')}
              </p>
            )}
            {stops?.below(step)}
          </li>
        )
      })}
    </ol>
  )
}
