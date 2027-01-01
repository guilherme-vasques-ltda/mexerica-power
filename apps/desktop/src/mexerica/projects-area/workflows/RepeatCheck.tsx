import { Checkbox } from '../../../components/ui/checkbox'
import { t } from '../../../i18n'

export function RepeatCheck({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean
  disabled: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <div className="space-y-2 text-[12.5px] text-secondary">
      <p>
        {t(
          'If this step sends or publishes something, check whether it already went out before trying again.',
        )}
      </p>
      <label className="flex items-center gap-2">
        <Checkbox checked={checked} onCheckedChange={onChange} disabled={disabled} />
        {t('I checked')}
      </label>
    </div>
  )
}
