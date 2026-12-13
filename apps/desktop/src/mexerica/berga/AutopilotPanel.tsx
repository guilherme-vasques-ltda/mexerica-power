// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation, useQuery } from '@tanstack/react-query'
import { History, Pause, Search, SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import {
  diagnoseErrorNotice,
  diagnoseSuccessNotice,
  scheduleSummaryLine,
} from './autopilot-notices'
import { AutopilotActivityList } from './AutopilotActivityList'
import { AutopilotProposalList } from './AutopilotProposalList'
import { AutopilotScheduleSettings } from './AutopilotScheduleSettings'
import { runAutopilotDiagnose, saveAutopilotSettings } from './client'
import {
  autopilotAuditQuery,
  autopilotProposalsQuery,
  autopilotSettingsQuery,
  bergaKeys,
  useBergaAutopilotAssistedEnabled,
  useBergaAutopilotAutoEnabled,
  useBergaAutopilotEnabled,
  useBergaAutopilotScheduleEnabled,
} from './queries'

import type { AutopilotNotice } from './autopilot-notices'

type Props = {
  teamId: string
  userId: string
  onOpenSession: (sessionId: string) => void
}

function AutopilotHeader({
  count,
  activitySupported,
  scheduleSupported,
  showActivity,
  showSettings,
  checking,
  onToggleActivity,
  onToggleSettings,
  onDiagnose,
}: {
  count: number
  activitySupported: boolean
  scheduleSupported: boolean
  showActivity: boolean
  showSettings: boolean
  checking: boolean
  onToggleActivity: () => void
  onToggleSettings: () => void
  onDiagnose: () => void
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-primary">
        {t('Stalled tasks')}
        {count > 0 && (
          <span className="ml-1.5 font-medium tabular-nums text-secondary">{count}</span>
        )}
      </h2>
      <div className="flex shrink-0 items-center gap-1.5">
        {activitySupported && (
          <Button
            size="xs"
            variant="secondary"
            aria-expanded={showActivity}
            onClick={onToggleActivity}
          >
            <History aria-hidden className="size-3.5" />
            {t('Activity')}
          </Button>
        )}
        {scheduleSupported && (
          <Button
            size="xs"
            variant="secondary"
            aria-expanded={showSettings}
            onClick={onToggleSettings}
          >
            <SlidersHorizontal aria-hidden className="size-3.5" />
            {t('Schedule')}
          </Button>
        )}
        <Button size="xs" variant="secondary" disabled={checking} onClick={onDiagnose}>
          <Search aria-hidden className="size-3.5" />
          {checking ? t('Checking…') : t('Check now')}
        </Button>
      </div>
    </div>
  )
}

function AutopilotSummaryBar({
  summaryLine,
  showQuickPause,
  pausing,
  onPause,
}: {
  summaryLine: string | null
  showQuickPause: boolean
  pausing: boolean
  onPause: () => void
}) {
  if (!summaryLine && !showQuickPause) return null

  return (
    <div className="flex items-center justify-between gap-2 text-xs text-secondary">
      <span className="min-w-0 flex-1">{summaryLine}</span>
      {showQuickPause && (
        <Button size="xs" variant="secondary" disabled={pausing} onClick={onPause}>
          <Pause aria-hidden className="size-3" />
          {t('Pause')}
        </Button>
      )}
    </div>
  )
}

function showDiagnoseNotice(notice: AutopilotNotice) {
  if (notice.kind === 'error') toast.error(notice.text)
  else if (notice.kind === 'success') toast.success(notice.text)
  else toast.info(notice.text)
}

function canQuickPause(
  scheduleSupported: boolean,
  autoSupported: boolean,
  settings: { scheduleEnabled: boolean; autonomousEnabled: boolean; paused: boolean } | undefined,
): boolean {
  return Boolean(
    scheduleSupported &&
    autoSupported &&
    settings?.scheduleEnabled &&
    settings.autonomousEnabled &&
    !settings.paused,
  )
}

/** Stalled private task diagnostics, assisted sending, opt-in schedule and bounded autonomous nudges. */
export function AutopilotPanel({ teamId, userId, onOpenSession }: Props) {
  const enabled = useBergaAutopilotEnabled(teamId)
  const assistedEnabled = useBergaAutopilotAssistedEnabled(teamId)
  const scheduleSupported = useBergaAutopilotScheduleEnabled(teamId)
  const autoSupported = useBergaAutopilotAutoEnabled(teamId)
  const activitySupported = assistedEnabled || autoSupported
  const [statusMessage, setStatusMessage] = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const [showActivity, setShowActivity] = useState(false)
  const list = useQuery({ ...autopilotProposalsQuery(teamId, userId), enabled }, queryClient)
  const settings = useQuery(
    { ...autopilotSettingsQuery(teamId, userId), enabled: enabled && scheduleSupported },
    queryClient,
  )
  const audit = useQuery(
    {
      ...autopilotAuditQuery(teamId, userId),
      enabled: enabled && activitySupported && showActivity,
    },
    queryClient,
  )
  const diagnose = useMutation(
    {
      mutationFn: () => runAutopilotDiagnose(teamId, locale),
      networkMode: 'always',
      onSuccess: (result) => {
        queryClient.setQueryData(bergaKeys.autopilot(teamId, userId), result.proposals)
        const notice = diagnoseSuccessNotice(result)

        setStatusMessage(notice.text)
        showDiagnoseNotice(notice)
      },
      onError: (error) => {
        const notice = diagnoseErrorNotice(error)

        setStatusMessage(notice.text)
        showDiagnoseNotice(notice)
      },
    },
    queryClient,
  )
  const quickPause = useMutation(
    {
      mutationFn: () => {
        if (!settings.data) throw new Error('Missing settings')

        return saveAutopilotSettings(teamId, {
          revision: settings.data.revision,
          paused: true,
          locale,
        })
      },
      networkMode: 'always',
      onSuccess: (updated) => {
        queryClient.setQueryData(bergaKeys.autopilotSettings(teamId, userId), updated)
        const message = t('Automatic checks are paused.')

        setStatusMessage(message)
        toast.info(message)
      },
      onError: () => {
        toast.error(t('Could not update schedule settings.'))
        void queryClient.invalidateQueries({
          queryKey: bergaKeys.autopilotSettings(teamId, userId),
        })
      },
    },
    queryClient,
  )

  if (!enabled) return null
  const proposals = list.data ?? []
  const summaryLine = scheduleSummaryLine(settings.data, scheduleSupported && !showSettings)
  const showQuickPause = canQuickPause(scheduleSupported, autoSupported, settings.data)

  return (
    <section aria-label={t('Stalled tasks')} className="flex flex-col gap-2">
      <AutopilotHeader
        count={proposals.length}
        activitySupported={activitySupported}
        scheduleSupported={scheduleSupported}
        showActivity={showActivity}
        showSettings={showSettings}
        checking={diagnose.isPending}
        onToggleActivity={() => setShowActivity((open) => !open)}
        onToggleSettings={() => setShowSettings((open) => !open)}
        onDiagnose={() => diagnose.mutate()}
      />
      <AutopilotSummaryBar
        summaryLine={summaryLine}
        showQuickPause={showQuickPause}
        pausing={quickPause.isPending}
        onPause={() => quickPause.mutate()}
      />
      {scheduleSupported && showSettings && (
        <AutopilotScheduleSettings
          teamId={teamId}
          userId={userId}
          settings={settings.data}
          autoEnabled={autoSupported}
          isPending={settings.isPending}
          isError={settings.isError}
          onRetry={() => void settings.refetch()}
          onStatus={setStatusMessage}
        />
      )}
      {activitySupported && showActivity && (
        <AutopilotActivityList
          entries={audit.data}
          isPending={audit.isPending}
          isError={audit.isError}
          onRetry={() => void audit.refetch()}
          onOpenSession={onOpenSession}
        />
      )}
      {statusMessage && (
        <p role="status" aria-live="polite" className="sr-only">
          {statusMessage}
        </p>
      )}
      <AutopilotProposalList
        isPending={list.isPending}
        isError={list.isError}
        hasData={list.data !== undefined}
        proposals={proposals}
        teamId={teamId}
        userId={userId}
        assistedEnabled={assistedEnabled}
        autonomousActive={showQuickPause}
        onStatus={setStatusMessage}
        onRetry={() => void list.refetch()}
        onOpenSession={onOpenSession}
      />
    </section>
  )
}
