import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { presetPreference } from '../chat/presetPreference'

export function ModelPresetPreference() {
  const enabled = presetPreference.use()
  const label = t('Show saved model settings in the model picker.')

  return (
    <div className="mt-3 flex items-center justify-between gap-4">
      <span className="text-[13px] text-main">{label}</span>
      <Switch label={label} checked={enabled} onChange={presetPreference.set} />
    </div>
  )
}
