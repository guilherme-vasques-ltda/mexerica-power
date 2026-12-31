import { RangeSwitch } from '../../components/ui/range-switch'
import { t } from '../../i18n'

import { completeSettings } from './settings-mode'

/** Simple or Complete, at the foot of the Settings list. */
export function SettingsModeSwitch() {
  const full = completeSettings.use()

  return (
    <div className="mt-2 space-y-1.5 border-t border-line-control/60 px-2 pt-3">
      <div className="w-fit">
        <RangeSwitch
          label={t('How much Settings shows')}
          value={full ? 'complete' : 'simple'}
          options={[
            { value: 'simple', label: t('Simple|settings') },
            { value: 'complete', label: t('Complete|settings') },
          ]}
          onChange={(mode) => completeSettings.set(mode === 'complete')}
        />
      </div>
      <p className="text-[12px] text-tertiary">
        {full ? t('Everything in view. Nothing changes place.') : t('Only what most people use.')}
      </p>
    </div>
  )
}
