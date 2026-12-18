import clsx from 'clsx'

import { t } from '../../i18n'

/** Where a connector comes from: built into Mexerica (orange), or reached through Mexerica Plugins (green). */
export function SourceTag({ source }: { source: 'native' | 'plugins' }) {
  return (
    <span
      data-source={source}
      className={clsx(
        'flex-none rounded border px-1 py-px text-[9.5px] font-medium leading-tight',
        source === 'native'
          ? 'border-action-primary/30 bg-action-primary/20 text-main'
          : 'border-status-success/30 bg-status-success/20 text-main',
      )}
    >
      {source === 'native' ? t('Mexerica Native') : t('Mexerica Plugins')}
    </span>
  )
}
