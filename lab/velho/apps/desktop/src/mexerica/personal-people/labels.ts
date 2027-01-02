import { locale, t } from '../../i18n'

import { categoryLabel } from '../personal-areas/categories'

import { PeopleError } from './client'
import { nextDate, nextRoutine, validDate } from './dates'

import type { Person, PersonFields } from './contract'

export const denied = (error: unknown) =>
  error instanceof PeopleError && error.status >= 401 && error.status <= 404
export const transient = (error: unknown) =>
  !(error instanceof PeopleError) ||
  error.status === 0 ||
  error.status === 408 ||
  error.status === 429 ||
  error.status >= 500 ||
  error.code === 'personal_people_busy'

export const blocked = (error: unknown) =>
  error instanceof PeopleError && error.code === 'personal_people_blocked'

export function failure(error: unknown) {
  if (blocked(error))
    return t('No connection. Your changes stay here and saving waits until it is back.')
  if (error instanceof PeopleError && error.code === 'personal_people_conflict')
    return t('This person changed elsewhere. Your changes are still here.')
  if (error instanceof PeopleError && error.code === 'personal_people_capacity')
    return t('You reached the limit of people for this pilot.')
  if (transient(error)) return t('Not saved. Check your connection and try again.')

  return t('This change was refused. Reload and try again.')
}

export const emptyFields = (name: string): PersonFields => ({
  name,
  relation: '',
  notes: '',
  dates: [],
  routines: [],
})

export function formatDay(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export function upcoming(person: Person, today: string) {
  const dates = [
    ...person.dates.map((date) => nextDate(date, today)?.date),
    ...person.routines.map((routine) => nextRoutine(routine, today)?.date),
  ].filter((day): day is string => Boolean(day))

  return dates.toSorted((a, b) => a.localeCompare(b))[0]
}

/** A row's second line: the category, then the newest history line or the next date. */
export function rowSummary(person: Person, today: string) {
  const next = upcoming(person, today)
  const recent = person.log?.at(-1)?.text ?? (next && t('Next: {date}', { date: formatDay(next) }))

  return (
    [categoryLabel('people', person.relation), recent].filter(Boolean).join(' · ') ||
    t('No dates yet')
  )
}

export const UNITS = () => [
  { value: 'day', label: t('Days') },
  { value: 'week', label: t('Weeks') },
  { value: 'month', label: t('Months') },
  { value: 'year', label: t('Years') },
]
export const MONTHS = () =>
  Array.from({ length: 12 }, (_, index) => ({
    value: String(index + 1),
    label: new Date(Date.UTC(2001, index, 1)).toLocaleDateString(locale, {
      month: 'long',
      timeZone: 'UTC',
    }),
  }))
/** A contact travels only when the server gave one, so an older server never sees it. */
export const fieldsOf = ({
  name,
  relation,
  notes,
  contact,
  dates,
  routines,
}: PersonFields): PersonFields => ({
  name,
  relation,
  notes,
  ...(contact === undefined ? {} : { contact }),
  dates,
  routines,
})

export const invalidFields = (draft: PersonFields) =>
  !draft.name.trim() ||
  draft.dates.some((date) => !validDate(date) || !date.label.trim()) ||
  draft.routines.some((routine) => !routine.label.trim() || !routine.start || routine.every < 1)

export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/u)
    .slice(0, 2)
    .map((part) => part.charAt(0).toLocaleUpperCase())
    .join('')
