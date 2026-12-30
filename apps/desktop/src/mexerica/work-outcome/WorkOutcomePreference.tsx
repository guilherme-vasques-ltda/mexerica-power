import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { workOutcomePreference } from './preference'

export function WorkOutcomePreference() {
  const shown = workOutcomePreference.use()
  const label = t('Show work summaries')

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">{t('Outcome')}</legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{label}</span>
        <Switch label={label} checked={shown} onChange={workOutcomePreference.set} />
      </div>
    </fieldset>
  )
}
