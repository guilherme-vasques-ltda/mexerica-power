import { Switch } from '../../../components/ui/Switch'
import { t } from '../../../i18n'

import { setBergaScreen, useBergaScreen } from './preference'

export function BergaScreenSetting({ teamId, userId }: { teamId: string; userId: string }) {
  const on = useBergaScreen(teamId, userId)
  const title = t('Try Berga’s new screen')

  return (
    <div className="mt-5 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-main">{title}</p>
        <p className="mt-1 text-[12px] text-tertiary">
          {t(
            'A cleaner chat with Berga and a simpler list on this computer. Turn it off to go back to today’s screen.',
          )}
        </p>
      </div>
      <Switch
        checked={on}
        label={title}
        onChange={(next) => setBergaScreen(teamId, userId, next)}
      />
    </div>
  )
}
