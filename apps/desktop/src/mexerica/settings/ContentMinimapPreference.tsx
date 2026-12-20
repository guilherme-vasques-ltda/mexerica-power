import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { setContentMinimapEnabled, useContentMinimapEnabled } from '../minimap/preference'

/** Appearance group: whether long conversations and documents show their map. */
export function ContentMinimapPreference() {
  const shown = useContentMinimapEnabled()
  const description = t('Shows a map to jump to any part of a long conversation or document.')

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Conversations')}
      </legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch label={description} checked={shown} onChange={setContentMinimapEnabled} />
      </div>
    </fieldset>
  )
}
