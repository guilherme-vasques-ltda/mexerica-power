import { t } from '../../i18n'
import { effortLabel, modelChoiceLabel } from '../../lib/configLabels'

import type { SessionConfigState } from '../../api/session-config-types'
import type { ModelPreset } from './presetChoices'

export function summary(data: SessionConfigState, pick: ModelPreset['pick']) {
  const model = data.options
    .find((o) => o.kind === 'model')
    ?.options.find((o) => o.value === pick.model)
  const effort = data.options
    .find((o) => o.kind === 'effort')
    ?.options.find((o) => o.value === pick.effort)
  const speed =
    pick.fast === 'ultrafast' ? t('Ultrafast mode') : pick.fast === 'on' ? t('Fast') : t('Normal')

  return [model && modelChoiceLabel(model), effort && effortLabel(effort), pick.fast && speed]
    .filter(Boolean)
    .join(' · ')
}
