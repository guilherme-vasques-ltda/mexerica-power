import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { setWaitingTipsEnabled, useWaitingTipsEnabled } from '../waiting-tip/preference'

/** Appearance group: whether a long wait teaches something about the app. */
export function WaitingTipsPreference() {
  const shown = useWaitingTipsEnabled()
  const description = t('Shows a short tip about the app when a reply takes a while.')

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Tips while you wait')}
      </legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch label={description} checked={shown} onChange={setWaitingTipsEnabled} />
      </div>
    </fieldset>
  )
}
