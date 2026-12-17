import clsx from 'clsx'

import { t } from '../../i18n'

/** Where a connector comes from: built into Mexerica (orange), or reached through Mexerica Plugins (green). */
export function SourceTag({ source }: { source: 'native' | 'plugins' }) {
  return (
    <span
      data-source={source}
      className={clsx(
        'flex-none rounded border px-1 py-px text-[10px] font-medium leading-tight',
        source === 'native'
          ? 'border-orange-200 bg-orange-100 text-orange-900 dark:border-orange-400/30 dark:bg-orange-400/15 dark:text-orange-200'
          : 'border-green-200 bg-green-100 text-green-900 dark:border-green-400/30 dark:bg-green-400/15 dark:text-green-200',
      )}
    >
      {source === 'native' ? t('Mexerica Native') : t('Mexerica Plugins')}
    </span>
  )
}
