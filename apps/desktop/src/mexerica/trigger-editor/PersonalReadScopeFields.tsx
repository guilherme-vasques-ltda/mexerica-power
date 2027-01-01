import { useId, useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'

import { contactLabel } from './personalReads'

import type { PersonalReadArea, PersonalReadScope } from './personalReadContract'
import type { PersonalReadOptions } from './personalReads'
import type { AppSelectOption } from '../../components/ui/select'

const ALL = 'all'
const choice = (value: string) => `one:${value}`
const selected = (value: string) => (value === ALL ? null : value.slice(4))

export function PersonalReadScopeFields({
  area,
  options,
  onChange,
}: {
  area: PersonalReadArea
  options: PersonalReadOptions
  onChange: (scope: PersonalReadScope | null, creation: number | null) => void
}) {
  const id = useId()
  const [value, setValue] = useState('')
  const [name, setName] = useState(false)
  const [date, setDate] = useState('')
  const people =
    value === ALL ? options.people : options.people.filter(({ id }) => id === selected(value))
  const labels = [...new Set(people.flatMap(({ dates }) => dates))].sort((a, b) =>
    a.localeCompare(b),
  )
  const [label, all, entries]: [string, string, AppSelectOption[]] =
    area === 'notes'
      ? [
          t('Category'),
          t('All categories'),
          options.categories.map((category) => ({
            value: choice(category),
            label: category || t('Uncategorized'),
          })),
        ]
      : area === 'tasks'
        ? [
            t('List'),
            t('All lists'),
            options.lists.map(({ id, name }) => ({ value: choice(id), label: name || t('Inbox') })),
          ]
        : [
            t('Contact'),
            t('All contacts'),
            options.people.map((person) => ({
              value: choice(person.id),
              label: contactLabel(person),
            })),
          ]

  const change = (next: string, byName: boolean, dateLabel: string) => {
    const scope = selected(next)

    if (!next) onChange(null, null)
    else if (area === 'notes') onChange({ area, category: scope }, null)
    else if (area === 'tasks') {
      const list = options.lists.find(({ id }) => id === scope)

      onChange(scope === null || list ? { area, listId: scope } : null, list?.createdRev ?? null)
    } else {
      const person = options.people.find(({ id }) => id === scope)

      onChange(
        (scope === null || person) && (byName || dateLabel)
          ? { area, personId: scope, name: byName, dateLabel: dateLabel || null }
          : null,
        person?.createdRev ?? null,
      )
    }
  }

  return (
    <div className="space-y-3 text-sm">
      <div className="space-y-1">
        <label className="block text-secondary" htmlFor={id}>
          {label}
        </label>
        <AppSelect
          id={id}
          value={value}
          options={[{ value: ALL, label: all }, ...entries]}
          onValueChange={(next) => {
            setValue(next)
            setDate('')
            change(next, name, '')
          }}
        />
      </div>
      {area === 'people' && Boolean(value) && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${id}-name`}
              checked={name}
              onCheckedChange={(checked) => {
                setName(checked)
                change(value, checked, date)
              }}
            />
            <label htmlFor={`${id}-name`}>{t('Name|person')}</label>
          </div>
          {labels.length > 0 && (
            <div className="space-y-1">
              <label className="block text-secondary" htmlFor={`${id}-date`}>
                {t('Date name')}
              </label>
              <AppSelect
                id={`${id}-date`}
                value={choice(date)}
                options={[
                  { value: choice(''), label: t('No date') },
                  ...labels.map((label) => ({ value: choice(label), label })),
                ]}
                onValueChange={(next) => {
                  const label = selected(next) ?? ''

                  setDate(label)
                  change(value, name, label)
                }}
              />
              <p className="text-xs text-secondary">{t('Only the day and month are read.')}</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
