import { t } from '../../i18n'

/** Where a connector comes from: built into Mexerica, or reached through Mexerica Plugins. */
export function SourceTag({ source }: { source: 'native' | 'plugins' }) {
  return (
    <span className="flex-none rounded border border-line-control/55 px-1 py-px text-[10px] font-medium leading-tight text-tertiary">
      {source === 'native' ? t('Mexerica Native') : t('Mexerica Plugins')}
    </span>
  )
}
