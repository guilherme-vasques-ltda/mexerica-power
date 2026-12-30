import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { modelDetailsPreference } from './detailsPreference'

export function ModelDetailsPreference() {
  const enabled = modelDetailsPreference.use()
  const description = t('Show public model details in the model picker.')

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Model details')}
      </legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch label={description} checked={enabled} onChange={modelDetailsPreference.set} />
      </div>
    </fieldset>
  )
}
