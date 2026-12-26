// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import {
  diagnoseErrorNotice,
  diagnoseSuccessNotice,
  scheduleSummaryLine,
} from './autopilot-notices'
import { AutopilotActivityList } from './AutopilotActivityList'
import { AutopilotHeader, AutopilotSummaryBar } from './AutopilotHeader'
import { AutopilotProposalList } from './AutopilotProposalList'
import { AutopilotRulesPanel } from './AutopilotRulesPanel'
import { AutopilotScheduleSettings } from './AutopilotScheduleSettings'
import { runAutopilotDiagnose, saveAutopilotSettings } from './client'
import { directorKeys } from './director/director-queries'
import { DirectorEntry } from './director/DirectorEntry'
import {
  autopilotAuditQuery,
  autopilotProposalsQuery,
  autopilotRulesQuery,
  autopilotSettingsQuery,
  bergaKeys,
  useBergaAutopilotAssistedEnabled,
  useBergaAutopilotAutoEnabled,
  useBergaAutopilotEnabled,
  useBergaAutopilotRulesEnabled,
  useBergaAutopilotScheduleEnabled,
} from './queries'

import type { AutopilotNotice } from './autopilot-notices'
import type { AutopilotDrawer } from './AutopilotHeader'
import type { AutopilotActivity, AutopilotRulesList, AutopilotSettings } from './contract'

type Props = {
  teamId: string
  userId: string
  onOpenSession: (sessionId: string) => void
}

type QuerySlice<T> = {
  data?: T
  isPending: boolean
  isError: boolean
  refetch: () => Promise<unknown>
}

function AutopilotDrawerBody({
  drawer,
  teamId,
  userId,
  autoSupported,
  rules,
  settings,
  audit,
  onStatus,
  onOpenSession,
}: {
  drawer: AutopilotDrawer
  teamId: string
  userId: string
  autoSupported: boolean
  rules: QuerySlice<AutopilotRulesList>
  settings: QuerySlice<AutopilotSettings>
  audit: QuerySlice<AutopilotActivity>
  onStatus: (message: string) => void
  onOpenSession: (sessionId: string) => void
}) {
  if (drawer === 'rules') {
    return (
      <AutopilotRulesPanel
        teamId={teamId}
        userId={userId}
        data={rules.data}
        isPending={rules.isPending}
        isError={rules.isError}
        onRetry={() => void rules.refetch()}
        onStatus={onStatus}
        onOpenSession={onOpenSession}
      />
    )
  }
  if (drawer === 'schedule') {
    return (
      <AutopilotScheduleSettings
        teamId={teamId}
        userId={userId}
        settings={settings.data}
        autoEnabled={autoSupported}
        isPending={settings.isPending}
        isError={settings.isError}
        onRetry={() => void settings.refetch()}
        onStatus={onStatus}
      />
    )
  }
  if (drawer === 'activity') {
    return (
      <AutopilotActivityList
        activity={audit.data}
        isPending={audit.isPending}
        isError={audit.isError}
        onRetry={() => void audit.refetch()}
        onOpenSession={onOpenSession}
      />
    )
  }

  return null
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

function resolveDrawer(
  drawer: AutopilotDrawer,
  caps: { rules: boolean; schedule: boolean; activity: boolean },
): AutopilotDrawer {
  if (drawer === 'rules' && caps.rules) return 'rules'
  if (drawer === 'schedule' && caps.schedule) return 'schedule'
  if (drawer === 'activity' && caps.activity) return 'activity'

  return 'none'
}

/** Stalled private task diagnostics, assisted sending, opt-in schedule and bounded autonomous nudges. */
export function AutopilotPanel({ teamId, userId, onOpenSession }: Props) {
  const enabled = useBergaAutopilotEnabled(teamId)
  const assistedEnabled = useBergaAutopilotAssistedEnabled(teamId)
  const scheduleSupported = useBergaAutopilotScheduleEnabled(teamId)
  const autoSupported = useBergaAutopilotAutoEnabled(teamId)
  const rulesSupported = useBergaAutopilotRulesEnabled(teamId)
  const [statusMessage, setStatusMessage] = useState('')
  const [drawer, setDrawer] = useState<AutopilotDrawer>('none')
  const list = useQuery({ ...autopilotProposalsQuery(teamId, userId), enabled }, queryClient)
  const settings = useQuery(
    { ...autopilotSettingsQuery(teamId, userId), enabled: enabled && scheduleSupported },
    queryClient,
  )
  const activitySupported =
    assistedEnabled || autoSupported || settings.data?.unreadPauseLimit !== undefined
  const audit = useQuery(
    {
      ...autopilotAuditQuery(teamId, userId),
      enabled: enabled && activitySupported && drawer === 'activity',
    },
    queryClient,
  )
  const rules = useQuery(
    {
      ...autopilotRulesQuery(teamId, userId),
      enabled: enabled && rulesSupported && drawer === 'rules',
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
  const setPaused = useMutation(
    {
      mutationFn: (paused: boolean) => {
        if (!settings.data) throw new Error('Missing settings')

        return saveAutopilotSettings(teamId, {
          revision: settings.data.revision,
          paused,
          locale,
        })
      },
      networkMode: 'always',
      onSettled: () =>
        queryClient.invalidateQueries({ queryKey: directorKeys.view(teamId, userId) }),
      onSuccess: (updated) => {
        queryClient.setQueryData(bergaKeys.autopilotSettings(teamId, userId), updated)
        void queryClient.invalidateQueries({ queryKey: bergaKeys.attention(teamId, userId) })
        const message = updated.paused
          ? t('Automatic checks are paused.')
          : t('Automatic checks resumed.')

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
  const summaryLine = scheduleSummaryLine(settings.data, scheduleSupported && drawer !== 'schedule')
  const showQuickPause = canQuickPause(scheduleSupported, autoSupported, settings.data)
  const toggleDrawer = (target: Exclude<AutopilotDrawer, 'none'>) =>
    setDrawer((current) => (current === target ? 'none' : target))

  const activeDrawer = resolveDrawer(drawer, {
    rules: rulesSupported,
    schedule: scheduleSupported,
    activity: activitySupported,
  })

  return (
    <section aria-label={t('Stalled tasks')} className="flex flex-col gap-2">
      <AutopilotHeader
        count={proposals.length}
        activitySupported={activitySupported}
        scheduleSupported={scheduleSupported}
        rulesSupported={rulesSupported}
        drawer={activeDrawer}
        checking={diagnose.isPending}
        onToggleDrawer={toggleDrawer}
        onDiagnose={() => diagnose.mutate()}
        director={<DirectorEntry teamId={teamId} onOpenSession={onOpenSession} />}
      />
      <AutopilotSummaryBar
        summaryLine={summaryLine}
        settings={settings.data}
        showQuickPause={showQuickPause}
        saving={setPaused.isPending}
        onSetPaused={(paused) => setPaused.mutate(paused)}
      />
      <AutopilotDrawerBody
        drawer={activeDrawer}
        teamId={teamId}
        userId={userId}
        autoSupported={autoSupported}
        rules={rules}
        settings={settings}
        audit={audit}
        onStatus={setStatusMessage}
        onOpenSession={onOpenSession}
      />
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
