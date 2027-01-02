import { t } from '../../i18n/index.ts'

import type { ActivityDetailLevel } from './preference.ts'

export type ActivityDetailOption = {
  value: ActivityDetailLevel
  label: string
  description: string
}

export function activityDetailOptions(): ActivityDetailOption[] {
  return [
    {
      value: 'everything',
      label: t('Show everything'),
      description: t('Shows every step and message.'),
    },
    {
      value: 'hide-successful',
      label: t('Hide successful steps'),
      description: t('Hides steps that finished without errors.'),
    },
    {
      value: 'hide-technical',
      label: t('Hide technical steps'),
      description: t('Shows only a working indicator, then the final answer.'),
    },
    {
      value: 'zen',
      label: t('Zen mode'),
      description: t('Shows only your requests, final answers and interactive cards.'),
    },
  ]
}

export function hiddenStepsLabel(count: number): string {
  if (count === 1) return t('Show 1 hidden step')

  return t('Show {n} hidden steps', { n: count })
}
