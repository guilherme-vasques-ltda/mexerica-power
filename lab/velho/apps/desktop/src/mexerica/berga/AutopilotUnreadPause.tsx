import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { unreadDaysLabel, unreadLimitLabel } from './autopilot-guard-texts'
import { AUTOPILOT_UNREAD_DAYS, AUTOPILOT_UNREAD_LIMITS } from './contract'

import type {
  AutopilotSettings,
  AutopilotSettingsPatch,
  AutopilotUnreadDays,
  AutopilotUnreadLimit,
} from './contract'

/** When unread notices pause the checks. Hidden on a server that cannot do it. */
export function AutopilotUnreadPause({
  settings,
  busy,
  onSave,
}: {
  settings: AutopilotSettings
  busy: boolean
  onSave: (change: Omit<AutopilotSettingsPatch, 'revision'>) => void
}) {
  const { unreadPauseLimit, unreadPauseDays } = settings

  if (unreadPauseLimit === undefined || unreadPauseDays === undefined) return null

  return (
    <div className="flex flex-col gap-2 border-t border-line-control/60 pt-2.5">
      <div>
        <p className="font-medium text-primary">{t('Pause when notices go unread')}</p>
        <p className="text-xs text-secondary">
          {t(
            'Only notices from automatic checks count. Opening Stalled tasks marks them as read. The checks stay paused until you resume them.',
          )}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <AppSelect
          size="sm"
          ariaLabel={t('Unread notices before pausing')}
          value={String(unreadPauseLimit)}
          options={AUTOPILOT_UNREAD_LIMITS.map((limit) => ({
            value: String(limit),
            label: unreadLimitLabel(limit),
          }))}
          disabled={busy}
          onValueChange={(value) =>
            onSave({ unreadPauseLimit: Number(value) as AutopilotUnreadLimit })
          }
        />
        {unreadPauseLimit > 0 && (
          <AppSelect
            size="sm"
            ariaLabel={t('How long a notice stays unread before it counts')}
            value={String(unreadPauseDays)}
            options={AUTOPILOT_UNREAD_DAYS.map((days) => ({
              value: String(days),
              label: unreadDaysLabel(days),
            }))}
            disabled={busy}
            onValueChange={(value) =>
              onSave({ unreadPauseDays: Number(value) as AutopilotUnreadDays })
            }
          />
        )}
      </div>
    </div>
  )
}
