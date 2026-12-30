import { t } from '../../i18n/index.ts'

import type {
  BriefAnswer,
  Brief,
  BriefPreferences,
  BriefSourceState,
  LearnedRule,
  OptInSource,
} from './types.ts'

export type BriefScope = { teamId: string; userId: string }
export type BriefChange =
  | { kind: 'dismiss'; id: string }
  | { kind: 'opened'; id: string }
  | { kind: 'answer'; id: string; answer: BriefAnswer }
  | { kind: 'noticeReply'; id: string; revision: string; text: string }
  | { kind: 'confirmNoticeReply'; id: string; token: string; accept: boolean }
  | { kind: 'undoRule'; id: string }
  | { kind: 'prefs'; prefs: Partial<BriefPreferences> }
  /** This computer's time zone, which the app sends by itself. */
  | { kind: 'zone'; timeZone: string }

export type BriefWrite = {
  pending: boolean
  mutate: (
    change: BriefChange,
    options?: { onSuccess?: (result: Brief) => void; onError?: (error: Error) => void },
  ) => void
}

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

export const answerLabel = (answer: BriefAnswer) =>
  ({ earlier: t('Sooner'), later: t('Later'), never: t('Not needed') })[answer]

/** What a learned rule covers, and what it does with those notices. */
export function ruleSubject({ kind, name }: Pick<LearnedRule, 'kind' | 'name'>): string {
  if (kind === 'git_recovered') return t('Pull request unblocked')
  const subject = kind === 'mail' ? t('Email') : t('Meetings')

  return name ? `${subject} · ${name}` : subject
}

export const ruleEffect = ({ answer, confirmed }: Pick<LearnedRule, 'answer' | 'confirmed'>) =>
  confirmed && answer === 'never'
    ? t('Hides optional notices')
    : {
        earlier: t('Shows when it happens'),
        later: t('Goes to the daily summary'),
        never: t('Does not show'),
      }[answer]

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
