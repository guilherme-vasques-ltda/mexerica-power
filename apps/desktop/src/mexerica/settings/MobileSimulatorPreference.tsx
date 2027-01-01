// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { hasComputer } from '../computer/here'
import {
  setMobileSimulatorEnabled,
  useMobileSimulatorEnabled,
} from '../mobile-simulator/preference'

import type { WindowMobileSimulatorApi } from '../../../shared/mexerica/mobile-simulator.ts'

/** Appearance group: whether project conversations offer the Mobile simulator. */
export function MobileSimulatorPreference() {
  const enabled = useMobileSimulatorEnabled()
  const description = t(
    'Shows a Mobile simulator option in project conversations, to see your iPhone or Android app next to the chat.',
  )

  if (
    !hasComputer() ||
    typeof (window as { api?: Partial<WindowMobileSimulatorApi> }).api?.mobileSimulator !==
      'function'
  )
    return null

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Mobile simulator')}
      </legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch label={description} checked={enabled} onChange={setMobileSimulatorEnabled} />
      </div>
    </fieldset>
  )
}
