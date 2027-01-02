import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { activityDetailOptions } from '../activity-detail/labels'
import {
  isActivityDetailLevel,
  setActivityDetailLevel,
  useActivityDetailLevel,
} from '../activity-detail/preference'

/** Appearance group: how much technical activity conversations show on this device. */
export function ActivityDetailPreference() {
  const level = useActivityDetailLevel()
  const options = activityDetailOptions()
  const selected = options.find((option) => option.value === level) ?? options[0]

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Technical activity')}
      </legend>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <span className="text-[13px] text-main">{selected.description}</span>
        <AppSelect
          value={level}
          onValueChange={(next) => {
            if (isActivityDetailLevel(next)) setActivityDetailLevel(next)
          }}
          options={options.map((option) => ({
            value: option.value,
            label: option.label,
            description: option.description,
          }))}
          ariaLabel={t('Technical activity')}
          size="sm"
          className="w-64"
        />
      </div>
    </fieldset>
  )
}
