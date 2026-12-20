import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { setEffortShortcutsEnabled, useEffortShortcutsEnabled } from './effortShortcutPref'

/** Turns the effort keyboard shortcuts on or off on this computer. */
export function EffortShortcutsSwitch() {
  const enabled = useEffortShortcutsEnabled()

  return (
    <div className="mx-5 mb-4 flex items-center justify-between gap-3 border-t border-line-control pt-3">
      <div className="min-w-0">
        <p className="text-[13px] text-main">{t('Effort shortcuts')}</p>
        <p className="text-[12px] text-tertiary">
          {t("Lower or raise the conversation's effort from the keyboard.")}
        </p>
      </div>
      <Switch
        checked={enabled}
        label={t('Effort shortcuts')}
        onChange={setEffortShortcutsEnabled}
      />
    </div>
  )
}
