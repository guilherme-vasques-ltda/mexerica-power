import { fieldClass } from '../../../components/ui/input-group'
import { AppSelect } from '../../../components/ui/select'
import { locale, t } from '../../../i18n'

import type { Journal } from '../../../../shared/mexerica/council-decision'

export const formatTime = (value: string) => new Date(value).toLocaleString(locale)
export const fromLocal = (value: string) => (value ? new Date(value).toISOString() : undefined)
export function toLocal(value?: string) {
  if (!value) return ''
  const date = new Date(value)

  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export function Field({
  label,
  value,
  change,
  limit = 500,
  date = false,
}: {
  label: string
  value?: string
  change: (value: string) => void
  limit?: number
  date?: boolean
}) {
  return (
    <label className="block space-y-1 text-secondary">
      <span>{label}</span>
      {date ? (
        <input
          type="datetime-local"
          className={fieldClass}
          value={value ?? ''}
          onChange={(e) => change(e.target.value)}
        />
      ) : (
        <textarea
          dir="auto"
          className={fieldClass}
          rows={2}
          maxLength={limit}
          value={value ?? ''}
          onChange={(e) => change(e.target.value)}
        />
      )}
    </label>
  )
}

export function Target({
  data,
  pick,
  value,
  mode,
}: {
  data: Journal
  pick: (value: string) => void
  value: string
  mode: 'watch' | 'learn' | 'publish'
}) {
  const options = [
    ...(mode === 'watch' ? [{ value: 'date', label: t('Date') }] : []),
    ...(mode === 'publish'
      ? []
      : data.tasks
          .filter((row) => mode !== 'watch' || row.eligible)
          .map((row) => ({
            value: 't' + row.id,
            label:
              t('Task') +
              ' · ' +
              row.title +
              ' · ' +
              formatTime(row.date) +
              ' · ' +
              row.id.slice(-6),
          }))),
    ...(mode === 'watch'
      ? []
      : data.projects.map((row) => ({
          value: 'p' + row.id,
          label: t('Project') + ' · ' + row.name + ' · ' + row.id.slice(-6),
        }))),
  ]

  return (
    <AppSelect
      ariaLabel={mode === 'publish' ? t('Choose a project') : t('Choose a task')}
      value={value}
      onValueChange={pick}
      options={[
        { value: '', label: mode === 'publish' ? t('Choose a project') : t('Choose a task') },
        ...options,
      ]}
    />
  )
}
