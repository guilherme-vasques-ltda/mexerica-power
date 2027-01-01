import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { returnReminders } from './preference'

export function ReturnReminderPreference() {
  const enabled = returnReminders.use()
  const label = t('Return reminders')

  return (
    <div className="mt-5 flex items-center justify-between gap-4">
      <span className="text-[13px] text-main">{label}</span>
      <Switch label={label} checked={enabled} onChange={returnReminders.set} />
    </div>
  )
}
