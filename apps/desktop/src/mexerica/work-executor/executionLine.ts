import { t } from '../../i18n/index.ts'

import type { WorkExecution } from './types.ts'

/** The row's second line: confirmed, asked and not reported are told apart in words. */
export function executionLine(
  execution: WorkExecution | undefined,
  currentRuntime: string | undefined,
): string | undefined {
  if (!execution) return
  const { asked, lastTurn } = execution
  const computer = asked?.runtimeLabel ?? currentRuntime

  if (lastTurn) {
    const [first, ...others] = lastTurn.models ?? []
    let model = t('Model not reported')

    if (first) {
      const shown = others.length ? `${first} +${String(others.length)}` : first

      model =
        lastTurn.modelSource === 'responded'
          ? t('Confirmed: {model}', { model: shown })
          : t('Configured: {model}', { model: shown })
    }
    const differs = lastTurn.comparison === 'different' && t('Differs from asked')

    return [differs, model, lastTurn.runtimeLabel].filter(Boolean).join(' · ')
  }
  if (asked?.model)
    return [t('Asked: {model}', { model: asked.model.value }), computer].filter(Boolean).join(' · ')

  return computer ? [t('Model not reported'), computer].join(' · ') : undefined
}
