// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ShieldCheck } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { autoSendStatusText } from './autopilot-notices'
import { AUTOPILOT_COOLDOWN_OPTIONS, AUTOPILOT_DAILY_AUTO_OPTIONS } from './contract'

import type {
  AutopilotCooldownMinutes,
  AutopilotSettings,
  AutopilotSettingsPatch,
} from './contract'

function cooldownLabel(minutes: AutopilotCooldownMinutes): string {
  if (minutes === 15) return t('15 min cooldown')
  if (minutes === 30) return t('30 min cooldown')
  if (minutes === 60) return t('1 hour cooldown')
  if (minutes === 120) return t('2 hours cooldown')

  return t('6 hours cooldown')
}

function dailyAutoOptions(current: number) {
  const values = new Set<number>(AUTOPILOT_DAILY_AUTO_OPTIONS)

  values.add(current)

  return [...values]
    .sort((a, b) => a - b)
    .map((count) => ({
      value: String(count),
      label: count === 1 ? t('1 reply per day') : t('{count} replies per day', { count }),
    }))
}

function AutoConsentBody({ limit }: { limit: number }) {
  return (
    <div className="space-y-2.5 text-[12.5px] text-secondary">
      <p>
        {t(
          'Berga Autopilot sends a fixed safe continuation or retry message automatically on your behalf without review, only for stalled private tasks with high confidence. It never sends AI-written instructions.',
        )}
      </p>
      <p>
        {t(
          'Shared, delegated, and Full Access tasks, decisions, and tasks with open or snoozed questions are always excluded.',
        )}
      </p>
      <p className="font-medium text-primary">
        {limit === 1
          ? t(
              'Capped at 1 reply per day with per-task cooldown, respecting quiet hours and Focus mode. You can pause or turn this off anytime.',
            )
          : t(
              'Capped at {limit} replies per day with per-task cooldown, respecting quiet hours and Focus mode. You can pause or turn this off anytime.',
              { limit },
            )}
      </p>
    </div>
  )
}

export function AutopilotAutoSection({
  settings,
  busy,
  onSave,
  onSaveAsync,
}: {
  settings: AutopilotSettings
  busy: boolean
  onSave: (change: Omit<AutopilotSettingsPatch, 'revision'>) => void
  onSaveAsync: (change: Omit<AutopilotSettingsPatch, 'revision'>) => Promise<void>
}) {
  const [confirmAuto, setConfirmAuto] = useState(false)
  const autoStatus = autoSendStatusText(settings)

  return (
    <div className="flex flex-col gap-2 border-t border-line-control/60 pt-2.5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-primary">{t('Bounded automatic replies')}</p>
          <p className="text-xs text-secondary">
            {t(
              'Sends high-confidence continuations or retries for private tasks only, within daily and cooldown caps.',
            )}
          </p>
        </div>
        <Switch
          checked={settings.autonomousEnabled}
          disabled={busy}
          label={t('Bounded automatic replies')}
          onChange={(next) => {
            if (next) setConfirmAuto(true)
            else onSave({ autonomousEnabled: false })
          }}
        />
      </div>
      {settings.autonomousEnabled && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <AppSelect
              size="sm"
              ariaLabel={t('Daily automatic reply limit')}
              value={String(settings.dailyAutoSendLimit)}
              options={dailyAutoOptions(settings.dailyAutoSendLimit)}
              disabled={busy}
              onValueChange={(value) => onSave({ dailyAutoSendLimit: Number(value) })}
            />
            <AppSelect
              size="sm"
              ariaLabel={t('Per-task cooldown')}
              value={String(settings.cooldownMinutes)}
              options={AUTOPILOT_COOLDOWN_OPTIONS.map((minutes) => ({
                value: String(minutes),
                label: cooldownLabel(minutes),
              }))}
              disabled={busy}
              onValueChange={(value) =>
                onSave({ cooldownMinutes: Number(value) as AutopilotCooldownMinutes })
              }
            />
          </div>
          {autoStatus && <p className="text-xs text-secondary">{autoStatus}</p>}
        </>
      )}
      {confirmAuto && (
        <AppAlertDialog
          open
          title={t('Turn on bounded automatic replies?')}
          description={<AutoConsentBody limit={settings.dailyAutoSendLimit} />}
          confirmLabel={t('Turn on automatic replies')}
          icon={<ShieldCheck aria-hidden className="size-4" />}
          onConfirm={() => onSaveAsync({ autonomousEnabled: true })}
          onClose={() => setConfirmAuto(false)}
        />
      )}
    </div>
  )
}
