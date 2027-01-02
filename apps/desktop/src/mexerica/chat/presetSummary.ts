import { t } from '../../i18n'
import { effortLabel, modelChoiceLabel } from '../../lib/configLabels'

import type { SessionConfigState } from '../../api/session-config-types'
import type { ModelPreset } from './presetChoices'

export function summary(data: SessionConfigState, pick?: ModelPreset['pick']) {
  const choice = (kind: 'model' | 'effort' | 'fast') => {
    const setting = data.options.find((o) => o.kind === kind)

    return setting?.options.find((o) => o.value === (pick ? pick[kind] : setting.currentValue))
  }
  const model = choice('model')
  const effort = choice('effort')
  const fast = choice('fast')?.value
  const speed =
    fast === 'ultrafast'
      ? t('Ultrafast mode')
      : fast === 'on'
        ? t('Fast')
        : fast === 'off' && t('Normal')

  return [model && modelChoiceLabel(model), effort && effortLabel(effort), speed]
    .filter(Boolean)
    .join(' · ')
}
