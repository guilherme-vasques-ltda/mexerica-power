import { t } from '../../i18n'

import type { ModelFavorite } from './modelFavorites'

/** Models starred under other engines: picking one shows its engine. */
export function OtherEngineFavorites({
  entries,
  onEngine,
}: {
  entries: readonly ModelFavorite[]
  onEngine?: (key: string) => void
}) {
  if (entries.length === 0) return null

  return (
    <div className="shrink-0 border-t border-line-control/60 p-1">
      <p className="px-2 py-1 text-xs text-tertiary">{t('On other engines')}</p>
      {entries.map((entry) => (
        <button
          key={`${entry.engine}|${entry.value}`}
          type="button"
          onClick={() => onEngine?.(entry.engine)}
          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-[13px] text-secondary outline-none hover:bg-state-hover focus-visible:bg-state-selected"
        >
          <span className="min-w-0 flex-1 truncate text-main">{entry.label}</span>
          <span className="shrink-0 text-xs">{entry.engineLabel}</span>
        </button>
      ))}
    </div>
  )
}
