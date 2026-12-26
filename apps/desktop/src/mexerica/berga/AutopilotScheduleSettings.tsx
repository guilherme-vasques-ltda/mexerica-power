// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation } from '@tanstack/react-query'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { lateText } from './autopilot-guard-texts'
import { scheduleStatusText } from './autopilot-notices'
import { AutopilotAutoSection } from './AutopilotAutoSection'
import { AutopilotUnreadPause } from './AutopilotUnreadPause'
import { BergaError, saveAutopilotSettings } from './client'
import { directorKeys } from './director/director-queries'
import { AUTOPILOT_DAILY_SCAN_OPTIONS, AUTOPILOT_INTERVAL_OPTIONS } from './contract'
import { bergaKeys } from './queries'

import type {
  AutopilotIntervalMinutes,
  AutopilotSettings,
  AutopilotSettingsPatch,
} from './contract'

function intervalLabel(minutes: AutopilotIntervalMinutes): string {
  if (minutes === 15) return t('Every 15 min')
  if (minutes === 30) return t('Every 30 min')
  if (minutes === 60) return t('Every hour')

  return t('Every 2 hours')
}

function dailyLimitOptions(current: number) {
  const values = new Set<number>(AUTOPILOT_DAILY_SCAN_OPTIONS)

  values.add(current)

  return [...values]
    .sort((a, b) => a - b)
    .map((count) => ({
      value: String(count),
      label: t('{count} per day', { count }),
    }))
}

function settingsErrorMessage(error: unknown): string {
  if (error instanceof BergaError && error.status === 409) {
    if (error.code === 'berga_autopilot_settings_conflict')
      return t('Settings changed elsewhere. Refreshed.')
    if (error.code === 'berga_autopilot_auto_disabled')
      return t('Bounded automatic replies are disabled on this server.')
  }

  return t('Could not update schedule settings.')
}

export function AutopilotScheduleSettings({
  teamId,
  userId,
  settings,
  autoEnabled,
  isPending,
  isError,
  onRetry,
  onStatus,
}: {
  teamId: string
  userId: string
  settings?: AutopilotSettings
  autoEnabled: boolean
  isPending: boolean
  isError: boolean
  onRetry: () => void
  onStatus: (message: string) => void
}) {
  const save = useMutation(
    {
      mutationFn: (change: Omit<AutopilotSettingsPatch, 'revision'>) => {
        if (!settings) throw new Error('Missing settings')

        return saveAutopilotSettings(teamId, {
          revision: settings.revision,
          locale,
          ...change,
        })
      },
      networkMode: 'always',
      onSettled: () =>
        queryClient.invalidateQueries({ queryKey: directorKeys.view(teamId, userId) }),
      onSuccess: (updated) => {
        queryClient.setQueryData(bergaKeys.autopilotSettings(teamId, userId), updated)
        void queryClient.invalidateQueries({ queryKey: bergaKeys.attention(teamId, userId) })
      },
      onError: (error) => {
        const message = settingsErrorMessage(error)

        onStatus(message)
        if (error instanceof BergaError && error.status === 409) toast.info(message)
        else toast.error(message)
        void queryClient.invalidateQueries({
          queryKey: bergaKeys.autopilotSettings(teamId, userId),
        })
      },
    },
    queryClient,
  )

  if (isPending && !settings) {
    return (
      <p role="status" className="text-[12.5px] text-secondary">
        {t('Loading…')}
      </p>
    )
  }
  if ((isError && !settings) || !settings) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-line-control/70 p-2.5 text-[12.5px] text-secondary">
        <span>{t('Could not load schedule settings.')}</span>
        <Button size="xs" variant="secondary" onClick={onRetry}>
          {t('Retry')}
        </Button>
      </div>
    )
  }

  const busy = save.isPending
  const status = scheduleStatusText(settings)
  const late = lateText(settings.lastScanDueAt)

  return (
    <div className="flex flex-col gap-2.5 rounded-lg border border-line-control/70 bg-surface-raised p-3 text-[12.5px]">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-primary">{t('Automatic checks')}</p>
          <p className="text-xs text-secondary">
            {autoEnabled &&
            settings.scheduleEnabled &&
            settings.autonomousEnabled &&
            !settings.paused
              ? t(
                  'Checks stalled private tasks in the background. Bounded automatic replies are on below.',
                )
              : t(
                  'Checks stalled private tasks in the background and creates proposals only. Nothing is sent automatically.',
                )}
          </p>
          <p className="text-xs text-secondary">
            {t(
              'Each check sends the text of up to 3 stalled private tasks to the AI to classify them, and uses your AI account or your team’s plan (up to {count} checks a day).',
              { count: settings.dailyScanLimit },
            )}
          </p>
        </div>
        <Switch
          checked={settings.scheduleEnabled}
          disabled={busy}
          label={t('Automatic checks')}
          onChange={(scheduleEnabled) => save.mutate({ scheduleEnabled })}
        />
      </div>
      {settings.scheduleEnabled && (
        <>
          <div className="flex items-center justify-between gap-3">
            <span className="text-primary">{t('Pause automatic checks')}</span>
            <Switch
              checked={settings.paused}
              disabled={busy}
              label={t('Pause automatic checks')}
              onChange={(paused) => save.mutate({ paused })}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <AppSelect
              size="sm"
              ariaLabel={t('Check every')}
              value={String(settings.intervalMinutes)}
              options={AUTOPILOT_INTERVAL_OPTIONS.map((minutes) => ({
                value: String(minutes),
                label: intervalLabel(minutes),
              }))}
              disabled={busy}
              onValueChange={(value) =>
                save.mutate({ intervalMinutes: Number(value) as AutopilotIntervalMinutes })
              }
            />
            <AppSelect
              size="sm"
              ariaLabel={t('Daily check limit')}
              value={String(settings.dailyScanLimit)}
              options={dailyLimitOptions(settings.dailyScanLimit)}
              disabled={busy}
              onValueChange={(value) => save.mutate({ dailyScanLimit: Number(value) })}
            />
          </div>
          <AutopilotUnreadPause
            settings={settings}
            busy={busy}
            onSave={(change) => save.mutate(change)}
          />
          {autoEnabled && (
            <AutopilotAutoSection
              settings={settings}
              busy={busy}
              onSave={(change) => save.mutate(change)}
              onSaveAsync={async (change) => {
                await save.mutateAsync(change)
              }}
            />
          )}
          {status && <p className="text-xs text-secondary">{status}</p>}
          {late && <p className="text-xs text-secondary">{late}</p>}
          {settings.lastSkipReason === 'runtime_unavailable' && (
            <p className="text-xs text-tertiary">
              {t('Last check skipped: computer or AI account unavailable.')}
            </p>
          )}
        </>
      )}
    </div>
  )
}
