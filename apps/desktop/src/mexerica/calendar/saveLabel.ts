// The words of the sign on an event whose change is being saved or was not confirmed.
import { t } from '../../i18n/index.ts'

import { sameTimes } from './savingState.ts'

import type { SaveMarkOf } from './savingState.ts'

export function saveStateText(phase: SaveMarkOf['phase']): string {
  if (phase === 'saving') return t('Saving…|calendarSave')
  if (phase === 'checking') return t('Checking…|calendarSave')
  if (phase === 'refused') return t('Not saved')
  if (phase === 'unconfirmed') return t('Not confirmed|calendarSave')

  return t('Changed elsewhere|calendarSave')
}

/** With two copies on the grid, which time each one is. */
export function saveLabel(save: SaveMarkOf): string {
  const state = saveStateText(save.phase)

  if (
    (save.phase !== 'checking' && save.phase !== 'unconfirmed') ||
    sameTimes(save.asked, save.google)
  )
    return state

  return `${state} · ${save.side === 'asked' ? t('Requested time|calendarSave') : t('Time on Google|calendarSave')}`
}
