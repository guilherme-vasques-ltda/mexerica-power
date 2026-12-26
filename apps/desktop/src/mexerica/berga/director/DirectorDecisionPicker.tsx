import { t } from '../../../i18n'

import { decisionProviders, GEMINI_DECISION } from './director-labels'
import { DirectorPicker } from './DirectorPicker'

import type { DirectorView } from './director-types'
import type { DirectorChange } from './useDirectorWrites'

/** Older servers only know about their own optional providers. */
export function DirectorDecisionPicker({
  view,
  busy,
  onSave,
}: {
  view: DirectorView
  busy: boolean
  onSave: (change: DirectorChange) => void
}) {
  const connections = view.decisionConnections
  const selected = view.decisionConnection ?? view.decisionModel
  const options = [
    ...(connections ?? []).map(({ id: value, route, label }) => ({
      value,
      provider: decisionProviders[route],
      name: route.endsWith('gemini') ? GEMINI_DECISION : 'Jev 1.16',
      detail: label,
      recommended: route.endsWith('gemini'),
    })),
    ...(view.decisionModels ?? []).map((value) => ({
      value,
      provider: decisionProviders[value],
      name: value === 'gemini' ? GEMINI_DECISION : 'Jev 1.16',
      detail: t('Server'),
      recommended: value === 'gemini',
    })),
  ]
  const empty = !options.length && !selected

  if (empty && !connections) return null

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 className="text-sm font-medium text-primary">
        {t('Decision model|director')}
        <span className="ms-2 text-xs font-normal text-tertiary">{t('Optional')}</span>
      </h3>
      <DirectorPicker
        label={t('Decision model|director')}
        disabled={busy}
        options={options}
        value={selected}
        reset={t('Off|director')}
        onChange={(value) => {
          if (value && !options.some((option) => option.value === value)) return
          const decisionModel = view.decisionModels?.find((m) => m === value) ?? null
          const decisionConnection = connections?.find((item) => item.id === value)?.id ?? null

          onSave({ decisionModel, ...(connections && { decisionConnection }) })
        }}
      />
      <p className="text-xs leading-4 text-secondary">
        {empty
          ? t('Compatible connections appear here. You can use just the main model.')
          : t(
              'For a second opinion, the provider receives only a structured summary of the action, scope, constraints and recognized corrections, not raw conversation data. Charges may apply.',
            )}
      </p>
    </div>
  )
}
