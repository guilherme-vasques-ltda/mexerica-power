import clsx from 'clsx'

import { t } from '../../../i18n'
import { partStatusOf } from '../../delegation-card/delegation'
import { PART_STATUSES, wordTone } from '../../delegation-card/partStatusView'
import { stepReason } from '../labels'

import type { BergaStep } from '../step-types'

/** A request's steps: each one's icon, title and state in words, and why when it stopped. */
export function ColumnSteps({
  steps,
  names,
}: {
  steps: readonly BergaStep[]
  names: ReadonlyMap<string, string>
}) {
  return (
    <ul aria-label={t('Steps')} className="flex flex-col">
      {steps.map((step, index) => {
        const status = partStatusOf(step)
        const { Icon, tone, label } = PART_STATUSES[status]
        const reason = step.usageHeld
          ? t('Usage limit reached')
          : stepReason(step, names.get(step.botId))

        return (
          <li
            key={`${String(index)}-${step.title}`}
            className="flex min-h-[29px] items-start gap-2.5 py-1 text-[13.5px]"
          >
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
              {reason && (
                <span className="block break-words text-[12px] text-secondary">{reason}</span>
              )}
            </span>
            <span className={clsx('shrink-0 text-[12.5px]', wordTone(status))}>{label()}</span>
          </li>
        )
      })}
    </ul>
  )
}
