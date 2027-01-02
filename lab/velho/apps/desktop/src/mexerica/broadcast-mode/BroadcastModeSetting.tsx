import { Kbd } from '../../components/ui/kbd'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { BroadcastTermsSetting } from './BroadcastTermsSetting'
import { setBroadcastMode, useBroadcastModeEnabled } from './broadcastStore'

/** Settings row for toggling Desktop Broadcast Mode in Privacy settings. */
export function BroadcastModeSetting() {
  const enabled = useBroadcastModeEnabled()

  return (
    <div className="mt-6 space-y-4 border-t border-line-control/60 pt-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[13px] font-medium text-main">
            <span>{t('Broadcast mode')}</span>
            <Kbd combo="mod+shift+b" />
          </div>
          <p className="mt-1 text-[12px] text-tertiary">
            {t(
              'Hides emails, IP addresses, keys, tokens, and monetary values on screen while sharing your screen, and starts images and previews covered. Visual only: does not replace server-side redaction or alter copied, drafted, or sent text.',
            )}
          </p>
        </div>
        <Switch
          label={t('Broadcast mode')}
          checked={enabled}
          onChange={(next) => setBroadcastMode(next)}
        />
      </div>
      <BroadcastTermsSetting enabled={enabled} />
    </div>
  )
}
