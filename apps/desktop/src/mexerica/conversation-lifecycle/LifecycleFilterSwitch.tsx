import clsx from 'clsx'

import { t } from '../../i18n'

import type { ConversationLifecycleFilter } from './contract'

const OPTIONS: ConversationLifecycleFilter[] = ['active', 'snoozed', 'settled']

const LABELS = {
  active: () => t('Active|filter'),
  snoozed: () => t('Snoozed|filter'),
  settled: () => t('Done|filter'),
}

/** The compact Active / Snoozed / Done switch, shared by the sidebar and the project groups. */
export function LifecycleFilterSwitch({
  value,
  onChange,
  compact,
  className,
}: {
  value: ConversationLifecycleFilter
  onChange: (value: ConversationLifecycleFilter) => void
  compact?: boolean
  className?: string
}) {
  return (
    <div
      role="group"
      aria-label={t('Status')}
      className={clsx(
        'inline-flex w-fit items-center gap-0.5 rounded-lg bg-surface-sunken p-0.5',
        className,
      )}
    >
      {OPTIONS.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={clsx(
            'rounded-md font-medium outline-none transition-colors focus-visible:ring-1 focus-visible:ring-line-focus',
            compact ? 'px-2 py-0.5 text-[11.5px]' : 'px-2.5 py-1 text-[13px]',
            value === option ? 'bg-surface-raised text-main' : 'text-tertiary hover:text-secondary',
          )}
        >
          {LABELS[option]()}
        </button>
      ))}
    </div>
  )
}
