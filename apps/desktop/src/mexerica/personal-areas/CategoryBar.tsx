import { t } from '../../i18n'

import type { Category } from './categories'

/** Filter chips: All, then each category with how many items it holds. */
export function CategoryBar({
  categories,
  value,
  total,
  label,
  onChange,
}: {
  categories: readonly Category[]
  value: string
  total: number
  label: string
  onChange: (value: string) => void
}) {
  const chips = [{ value: '', label: t('All|category'), count: total }, ...categories]

  return (
    <div className="personal-area-chips" role="group" aria-label={label}>
      {chips.map((chip) => (
        <button
          key={chip.value || 'all'}
          type="button"
          aria-pressed={value === chip.value}
          onClick={() => onChange(chip.value)}
        >
          <span>{chip.label}</span>
          {chip.count > 0 && <small aria-hidden>{chip.count}</small>}
        </button>
      ))}
    </div>
  )
}
