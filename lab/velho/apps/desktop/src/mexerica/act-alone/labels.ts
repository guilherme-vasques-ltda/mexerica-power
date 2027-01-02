import { locale, t } from '../../i18n/index.ts'
import { priorities, priorityName } from '../personal-tasks/inputs.ts'

import type { AloneKind, Change } from './types.ts'

export function kindName(kind: AloneKind): string {
  switch (kind) {
    case 'note':
      return t('Notes')
    case 'person':
      return t('People')
    case 'bot_face':
      return t('Bot faces')
    case 'rename':
      return t('Conversation names')
    case 'task':
      return t('My tasks')
  }
}

const FIELD: Record<string, () => string> = {
  name: () => t('Name|person'),
  relation: () => t('Category'),
  category: () => t('Category'),
  contact: () => t('Contact'),
  notes: () => t('Notes'),
  title: () => t('Title'),
  body: () => t('Text'),
  face: () => t('Face|bot'),
  priority: () => t('Priority'),
  due: () => t('Date'),
}

const clip = (text: string) => (text.length > 60 ? `${text.slice(0, 59)}…` : text) || '—'

export function when({ date, time }: { date: string; time?: string }): string {
  const day = new Date(`${date}T12:00:00`)
  const shown = Number.isFinite(day.getTime())
    ? new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' }).format(
        day,
      )
    : date

  return time ? `${shown}, ${time}` : shown
}

/** A task's priority and date travel as the server keeps them, and are said in the person's words. */
function valueText(field: string, value: string): string {
  if (field === 'priority') {
    const known = priorities.find((priority) => priority === value)

    return known ? priorityName(known) : value
  }
  if (field !== 'due' || !value) return value
  const [date = '', time] = value.split(' ')

  return when({ date, time })
}

export function changeText({ field, from, to }: Change): string {
  const [before, after] = [from, to].map((value) => clip(valueText(field, value)))

  return `${FIELD[field]?.() ?? field}: ${before} → ${after}`
}
