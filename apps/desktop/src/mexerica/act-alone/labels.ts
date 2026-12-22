import { t } from '../../i18n/index.ts'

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
  }
}

const FIELD: Record<string, () => string> = {
  name: () => t('Name'),
  relation: () => t('Category'),
  category: () => t('Category'),
  contact: () => t('Contact'),
  notes: () => t('Notes'),
  title: () => t('Title'),
  body: () => t('Text'),
  face: () => t('Face|bot'),
}

const clip = (text: string) => (text.length > 60 ? `${text.slice(0, 59)}…` : text) || '—'

export function changeText({ field, from, to }: Change): string {
  return `${FIELD[field]?.() ?? field}: ${clip(from)} → ${clip(to)}`
}
