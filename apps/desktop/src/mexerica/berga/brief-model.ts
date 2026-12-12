import { t } from '../../i18n/index.ts'

import type { BriefPreferences, BriefSourceState, OptInSource } from './types.ts'

export type BriefScope = { teamId: string; userId: string }
export type BriefChange =
  | { kind: 'dismiss'; id: string }
  | { kind: 'opened'; id: string }
  | { kind: 'prefs'; prefs: Partial<BriefPreferences> }

/** "08:30" for 510 minutes after midnight. */
export function minuteLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60)

  return `${String(hours).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

/** Every half hour, plus the saved minute when it is not on one. */
export function minuteOptions(saved: number) {
  const steps: number[] = Array.from({ length: 48 }, (_, index) => index * 30)

  if (!steps.includes(saved)) steps.push(saved)

  return steps
    .toSorted((a, b) => a - b)
    .map((value) => ({ value: String(value), label: minuteLabel(value) }))
}

export function computerZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    return ''
  }
}

export const sourceName = (source: OptInSource) =>
  ({ calendar: t('Calendar|bergaSource'), email: t('Email'), git: t('Git') })[source]

export function sourceStateLabel(state: BriefSourceState): string {
  switch (state) {
    case 'watching':
      return t('Watching')
    case 'paused':
      return t('Paused')
    case 'no_trigger':
      return t('No trigger set')
    case 'no_links':
      return t('Nothing linked')
    case 'off':
      return t('Off')
  }
}
