import { useEffect, useRef } from 'react'

import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { CategoryPicker } from '../personal-areas/CategoryPicker'

import { PersonDates } from './PersonDates'
import { PersonRoutines } from './PersonRoutines'

import type { Category } from '../personal-areas/categories'
import type { PersonFields } from './contract'

/** The fields of one person, shared by the dialogs that add and edit people. */
export function PersonForm({
  draft,
  categories,
  today,
  contact,
  onChange,
}: {
  draft: PersonFields
  categories: readonly Category[]
  today: string
  contact: boolean
  onChange: (next: Partial<PersonFields>) => void
}) {
  const nameRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    nameRef.current?.focus()
  }, [])

  return (
    <>
      <label className="flex flex-col gap-1 text-[12px] text-secondary">
        {t('Name|person')}
        <input
          ref={nameRef}
          className={`${fieldClass} h-9`}
          value={draft.name}
          maxLength={120}
          aria-invalid={!draft.name.trim()}
          onChange={(event) => onChange({ name: event.target.value })}
        />
      </label>
      <CategoryPicker
        kind="people"
        categories={categories}
        value={draft.relation}
        maxLength={60}
        onChange={(relation) => onChange({ relation })}
      />
      {contact && (
        <label className="flex flex-col gap-1 text-[12px] text-secondary">
          {t('Contact')}
          <input
            className={`${fieldClass} h-9`}
            value={draft.contact ?? ''}
            maxLength={200}
            placeholder={t('Phone, email or another way to reach them')}
            onChange={(event) => onChange({ contact: event.target.value })}
          />
        </label>
      )}
      <label className="flex flex-col gap-1 text-[12px] text-secondary">
        {t('Notes')}
        <textarea
          className={`${fieldClass} min-h-20 py-2`}
          value={draft.notes}
          maxLength={4000}
          onChange={(event) => onChange({ notes: event.target.value })}
        />
      </label>
      <PersonDates dates={draft.dates} today={today} onChange={(dates) => onChange({ dates })} />
      <PersonRoutines
        routines={draft.routines}
        today={today}
        onChange={(routines) => onChange({ routines })}
      />
    </>
  )
}
