import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { setDetectCodeEnabled, useDetectCodeEnabled } from './preference'

/** Appearance group: whether code written without a fence gets its code block. */
export function DetectCodePreference() {
  const enabled = useDetectCodeEnabled()
  const description = t('Finds code and data in messages and shows them indented, in a code block.')

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Code in messages')}
      </legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch label={description} checked={enabled} onChange={setDetectCodeEnabled} />
      </div>
    </fieldset>
  )
}
