import clsx from 'clsx'

import { t } from '../../i18n'

/** Where a connector comes from: built into Mexerica (orange), or reached through Mexerica Plugins (green). */
export function SourceTag({ source }: { source: 'native' | 'plugins' }) {
  return (
    <span
      data-source={source}
      className={clsx(
        'flex-none rounded-[3px] border px-[3px] text-[8px] font-normal leading-[11px]',
        source === 'native'
          ? 'border-action-primary/20 bg-action-primary/10 text-secondary'
          : 'border-status-success/20 bg-status-success/10 text-secondary',
      )}
    >
      {source === 'native' ? t('Mexerica Native') : t('Mexerica Plugins')}
    </span>
  )
}
