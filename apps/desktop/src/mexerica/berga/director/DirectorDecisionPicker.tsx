import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'

import { decisionLabel, GEMINI_DECISION } from './director-labels'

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
  const selected = view.decisionConnection ?? view.decisionModel ?? 'off'
  const options = [
    { value: 'off', label: t('Off|director') },
    ...(view.decisionModels ?? []).map((value) => ({
      value,
      label: value === 'gemini' ? GEMINI_DECISION : 'Jev 1.16',
    })),
    ...(connections ?? []).map((connection) => ({
      value: connection.id,
      label: decisionLabel(connection),
    })),
  ]
  const empty = options.length === 1 && selected === 'off'

  if (empty && !connections) return null

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-sm font-medium text-primary">{t('Decision model|director')}</span>
      <AppSelect
        size="sm"
        className="min-w-0 max-w-full self-start"
        triggerClassName="max-w-full"
        contentClassName="max-w-[calc(100vw-2rem)]"
        ariaLabel={t('Decision model|director')}
        disabled={busy || empty}
        value={selected}
        placeholder={t('Unavailable connection')}
        options={options}
        onValueChange={(value) => {
          if (!options.some((option) => option.value === value)) return
          const decisionModel = view.decisionModels?.find((m) => m === value) ?? null
          const decisionConnection = connections?.find((item) => item.id === value)?.id ?? null

          onSave({ decisionModel, ...(connections && { decisionConnection }) })
        }}
      />
      <p className="text-xs text-secondary">
        {empty
          ? t('Compatible connections appear here. You can use just the main model.')
          : t(
              'The provider checks your request and the Bot’s last question before an automatic reply. Charges may apply.',
            )}
      </p>
    </div>
  )
}
