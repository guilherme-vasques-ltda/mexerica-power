import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import type { WorkDestination } from './automatic-work'

export type PlacementMode = 'agent' | 'automatic' | 'cloud'

type Props = {
  mode: PlacementMode
  manualLabel: string
  available: boolean
  cloudCompatible: boolean
  localSetup: boolean
  sending: boolean
  uncertain: boolean
  predicted?: WorkDestination
  project?: { name: string; checked: boolean }
  onChange: (mode: string) => void
}

export function CloudPlacementPicker({
  mode,
  manualLabel,
  available,
  cloudCompatible,
  localSetup,
  sending,
  uncertain,
  predicted,
  project,
  onChange,
}: Props) {
  const cloud = mode === 'cloud' || (mode === 'automatic' && predicted?.place === 'cloud')
  const localReason = t('The selected local setup must run on its own computer.')
  const name = predicted?.place === 'computer' ? predicted.runtime.label : 'Mexerica Cloud'

  return (
    <div className="flex flex-wrap items-center gap-2 px-3">
      <AppSelect
        ariaLabel={t('Destination')}
        size="sm"
        value={mode}
        disabled={sending || uncertain}
        onValueChange={onChange}
        options={[
          { value: 'agent', label: manualLabel },
          {
            value: 'automatic',
            label: t('Automatic'),
            description: localSetup ? localReason : undefined,
            disabled: localSetup && mode !== 'automatic',
          },
          {
            value: 'cloud',
            label: 'Mexerica Cloud',
            description: localSetup || !cloudCompatible ? localReason : undefined,
            disabled: (!available || localSetup) && mode !== 'cloud',
          },
        ]}
      />
      {sending && (
        <span role="status" className="text-xs text-secondary">
          {t('Sending…')}
        </span>
      )}
      {uncertain && !sending && (
        <span role="status" className="text-xs text-secondary">
          {t('Retry the unchanged draft to confirm its earlier send.')}
        </span>
      )}
      {mode === 'automatic' && (
        <span role="status" className="text-xs text-secondary">
          {predicted
            ? t('Expected destination: {name}', { name })
            : t('No compatible destination is confirmed.')}
        </span>
      )}
      {cloud && (
        <span className="text-xs text-secondary">
          {t('Mexerica Cloud uses a separate working folder.')}{' '}
          {t('Uses this team’s Mexerica Cloud hours.')}
        </span>
      )}
      {mode !== 'agent' && project && (
        <span className="text-xs text-secondary">
          {project.checked
            ? t('Project access confirmed: {name}', { name: project.name })
            : t('Project access is not confirmed.')}
        </span>
      )}
    </div>
  )
}
