import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { BERGA_NAME } from '../berga/name'
import { setQuietWakes, useQuietWakes } from '../berga/quiet-wakes/preference'

/** Appearance group: whether Berga's background activity folds into one line. */
export function QuietWakesPreference() {
  const grouped = useQuietWakes()
  const description = t(
    'Groups Berga’s background activity into one line. Questions, approvals and updates for you always appear.',
  )

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">{BERGA_NAME}</legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch label={description} checked={grouped} onChange={setQuietWakes} />
      </div>
    </fieldset>
  )
}
