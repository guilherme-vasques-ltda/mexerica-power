import clsx from 'clsx'
import { Star } from 'lucide-react'

import { t } from '../../i18n'

export function FavoriteStar({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  const label = on ? t('Remove from favorites') : t('Add to favorites')

  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      title={label}
      aria-pressed={on}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onToggle()
      }}
      className={clsx(
        'flex size-5 shrink-0 items-center justify-center rounded text-tertiary hover:text-main',
        on
          ? 'text-status-attention'
          : 'opacity-0 group-hover:opacity-100 group-data-[highlighted]:opacity-100',
      )}
    >
      <Star aria-hidden className="size-3.5" fill={on ? 'currentColor' : 'none'} />
    </button>
  )
}
