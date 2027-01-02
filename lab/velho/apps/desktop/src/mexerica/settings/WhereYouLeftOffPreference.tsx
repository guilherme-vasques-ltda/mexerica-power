import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { setWhereYouLeftOff, useWhereYouLeftOffOn } from '../where-you-left-off/preference'

/** Appearance group: whether a conversation says what changed when the person comes back to it. */
export function WhereYouLeftOffPreference() {
  const shown = useWhereYouLeftOffOn()
  const description = t(
    'When you come back after 30 minutes, shows what changed and what needs you.',
  )

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Where you left off')}
      </legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch label={description} checked={shown} onChange={setWhereYouLeftOff} />
      </div>
    </fieldset>
  )
}
