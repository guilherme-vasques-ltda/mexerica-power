import { useId } from 'react'

import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { CATEGORY_NAME_LIMIT, categoryChoice, parseCategory } from './category-contract'
import { categoryOptions } from './category-labels'

import type { ProjectCategory } from './category-contract'

export function CategoryField({
  category,
  disabled,
  onChange,
}: {
  category?: ProjectCategory | null
  disabled: boolean
  onChange: (category: ProjectCategory | null) => void
}) {
  const id = useId()
  const choice = categoryChoice(category)

  return (
    <div className="space-y-1.5">
      <label htmlFor={id}>{t('Category')}</label>
      <AppSelect
        id={id}
        value={choice}
        disabled={disabled}
        options={categoryOptions()}
        triggerClassName="w-full sm:w-56"
        onValueChange={(value) => {
          if (value === 'custom') onChange({ name: '' })
          else onChange(value === 'general' ? null : (parseCategory(value) ?? null))
        }}
      />
      {choice === 'custom' && (
        <label className="block space-y-1">
          <span className="block">
            {t('Category name (up to {count} characters)', { count: CATEGORY_NAME_LIMIT })}
          </span>
          <input
            className={`${fieldClass} h-9 w-full px-3 sm:w-56`}
            maxLength={CATEGORY_NAME_LIMIT}
            required
            value={typeof category === 'object' && category ? category.name : ''}
            onChange={(event) => onChange({ name: event.target.value })}
          />
        </label>
      )}
    </div>
  )
}
