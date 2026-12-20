import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { comboText } from '../../lib/platform'

import { setWindowCaptureEnabled, useWindowCaptureEnabled } from './preference'

/** Appearance group: whether the window-capture shortcut and composer item are on. */
export function WindowCapturePreference() {
  const enabled = useWindowCaptureEnabled()
  const description = t('Capture a window of another app with {shortcut}.', {
    shortcut: comboText('mod+shift+2'),
  })

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Window capture')}
      </legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch
          label={description}
          checked={enabled}
          onChange={(next) => void setWindowCaptureEnabled(next)}
        />
      </div>
    </fieldset>
  )
}
