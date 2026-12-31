import clsx from 'clsx'

import { t } from '../../i18n'

import { UnreadDirections } from './UnreadDirections'

import type { ComponentProps } from 'react'

/** All or only unread, with the arrows to the nearest unread row of the list. */
export function UnreadSwitch({
  unreadOnly,
  onChange,
  list,
}: {
  unreadOnly: boolean
  onChange: (unreadOnly: boolean) => void
  list: ComponentProps<typeof UnreadDirections>['list']
}) {
  return (
    <div className="flex shrink-0 px-2.5 pb-1.5">
      <div
        role="group"
        aria-label={t('Unread')}
        className="inline-flex gap-0.5 rounded-lg bg-surface-sunken p-0.5"
      >
        {[false, true].map((value) => (
          <button
            key={String(value)}
            type="button"
            aria-pressed={unreadOnly === value}
            onClick={() => onChange(value)}
            className={clsx(
              'rounded-md px-2 py-0.5 text-[11.5px] font-medium outline-none focus-visible:ring-1 focus-visible:ring-line-focus',
              unreadOnly === value
                ? 'bg-surface-raised text-main'
                : 'text-tertiary hover:text-secondary',
            )}
          >
            {value ? t('Unread') : t('All|readFilter')}
          </button>
        ))}
      </div>
      <UnreadDirections list={list} />
    </div>
  )
}
