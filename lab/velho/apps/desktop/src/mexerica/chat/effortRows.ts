import { t } from '../../i18n/index.ts'
import { effortLabel } from '../../lib/configLabels.ts'
import { effortStops, resolvedEffort } from '../../lib/effortStops.ts'

import type { SessionConfigOption } from '../../api/session-config-types'

export type EffortRow = { value: string; label: string; current: boolean; isDefault: boolean }

/** The levels lowest first; the runtime's "default" is not a level, it marks one. */
export function effortRows(effort: SessionConfigOption | undefined): EffortRow[] {
  if (!effort) return []
  const choices = effort.options
  const running = resolvedEffort(choices, effort.currentValue)
  const fallback = choices.find((choice) => choice.value === 'default')?.description

  return effortStops(choices).map((choice) => ({
    value: choice.value,
    label: choice.value === 'minimal' ? t('Minimal') : effortLabel(choice),
    current: choice.value === running,
    isDefault: choice.value === fallback,
  }))
}
