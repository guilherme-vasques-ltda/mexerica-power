import { Plus } from 'lucide-react'
import { useId, useState } from 'react'

import { t } from '../../i18n'

import { canonicalCategory } from './categories'

import type { Category, CategoryKind } from './categories'

/**
 * Pick one category, or none. "New category" takes a name of the person's own; it
 * exists once something uses it.
 */
export function CategoryPicker({
  kind,
  categories,
  value,
  disabled,
  maxLength,
  onChange,
}: {
  kind: CategoryKind
  categories: readonly Category[]
  value: string
  disabled?: boolean
  maxLength: number
  onChange: (value: string) => void
}) {
  const current = canonicalCategory(kind, value)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const heading = useId()
  const options =
    categories.some((entry) => entry.value === current) || !current
      ? categories
      : [...categories, { value: current, label: current, count: 0, custom: true }]
  const commit = () => {
    const next = name.trim()

    setNaming(false)
    setName('')
    if (next) onChange(canonicalCategory(kind, next))
  }

  return (
    <div className="personal-area-picker" role="radiogroup" aria-labelledby={heading}>
      <span id={heading} className="personal-area-property-label">
        {t('Category')}
      </span>
      <div className="personal-area-chips">
        <button
          type="button"
          role="radio"
          aria-checked={!current}
          disabled={disabled}
          onClick={() => onChange('')}
        >
          {t('None|category')}
        </button>
        {options.map((entry) => (
          <button
            key={entry.value}
            type="button"
            role="radio"
            aria-checked={current === entry.value}
            disabled={disabled}
            onClick={() => onChange(entry.value)}
          >
            {entry.label}
          </button>
        ))}
        {naming ? (
          <input
            autoFocus
            className="personal-area-chip-input focus:border-line-focus"
            aria-label={t('New category name')}
            placeholder={t('New category name')}
            value={name}
            maxLength={maxLength}
            onChange={(event) => setName(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                commit()
              } else if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                setNaming(false)
                setName('')
              }
            }}
          />
        ) : (
          <button type="button" disabled={disabled} onClick={() => setNaming(true)}>
            <Plus size={13} aria-hidden />
            {t('New category')}
          </button>
        )}
      </div>
    </div>
  )
}
