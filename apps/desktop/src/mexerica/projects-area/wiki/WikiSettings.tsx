// The Wiki line of the project settings: who writes it, on which computer and how often.
import { useMutation } from '@tanstack/react-query'
import { BookOpen } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { AppSelect } from '../../../components/ui/select'
import { Switch } from '../../../components/ui/Switch'
import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { useRuntimeInstancesQuery } from '../../../lib/query/runtime'
import { agentDisplayName } from '../../../views/settings/agentPresentation'
import { ProjectBridgeError } from '../project-bridge.ts'

import { openProjectWiki } from './address'
import { saveWikiSettings } from './client'
import { useProjectWikiPagesEnabled, useWikiData, wikiKeys } from './queries'

import type { WikiAnswer, WikiSettingsInput } from '../../../../shared/mexerica/project-wiki.ts'
import type { RuntimeInstance } from '../../../types/runtime'
import type { ReactNode } from 'react'

const LIMITS = [3, 6, 12] as const

function settingsError(error: unknown): string {
  if (error instanceof ProjectBridgeError) {
    if (error.code === 'project_wiki_runtime_required') return t('Choose one of your AIs first.')
    if (error.code === 'project_wiki_runtime_unavailable')
      return t('The chosen AI is not available on that computer.')
    if (error.code === 'project_wiki_not_yours')
      return t('Only the person who turned on updates can change this.')
  }

  return t('Could not save the Wiki settings')
}

const deviceIdOf = (runtime: RuntimeInstance) => runtime.local?.deviceId ?? runtime.id
const deviceLabelOf = (runtime: RuntimeInstance) =>
  runtime.local?.deviceLabel.trim() || t('Computer')

function Row({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[52px] items-center gap-4 py-2 [&+&]:border-t [&+&]:border-line-control">
      <div className="min-w-0 flex-1">
        <strong className="block text-[15px] leading-[1.3] font-semibold text-primary">
          {title}
        </strong>
        <small className="block text-[12.5px] text-secondary">{hint}</small>
      </div>
      {children}
    </div>
  )
}

export function WikiSettings({ teamId, projectId }: { teamId: string; projectId: string }) {
  const userId = useCurrentUser()?.id ?? ''
  const enabled = useProjectWikiPagesEnabled(teamId)
  const { page } = useWikiData(teamId, userId, projectId)
  const runtimes = useRuntimeInstancesQuery(teamId)
  const save = useMutation(
    {
      mutationFn: (settings: WikiSettingsInput) => saveWikiSettings(teamId, projectId, settings),
      onSuccess: (answer: WikiAnswer) => {
        queryClient.setQueryData(wikiKeys.doc(teamId, userId, projectId), answer)
      },
      onError: (error: unknown) => toast.error(settingsError(error)),
    },
    queryClient,
  )

  if (!enabled) return null
  const wiki = page.data

  if (!wiki)
    return page.isError ? (
      <p role="alert" className="text-[12.5px] text-status-danger">
        {t('Could not load the Wiki.')}
      </p>
    ) : null
  const own = (runtimes.data ?? []).filter(
    (runtime) =>
      runtime.kind === 'local' &&
      runtime.status === 'active' &&
      runtime.local?.ownerUserId === userId &&
      !runtime.local.shared,
  )
  const currentRuntime = own.find((runtime) => runtime.id === wiki.auto.runtimeId)
  const currentDevice = currentRuntime ? deviceIdOf(currentRuntime) : ''
  const onDevice = own.filter((runtime) => deviceIdOf(runtime) === currentDevice)
  const aiPool = onDevice.length > 0 ? onDevice : own
  const aiOptions = aiPool.map((runtime) => ({
    value: runtime.id,
    label: agentDisplayName(runtime),
  }))
  const computers = [
    ...new Map(own.map((runtime) => [deviceIdOf(runtime), deviceLabelOf(runtime)])),
  ].map(([value, label]) => ({ value, label }))
  const perDay = wiki.auto.perDay
  const perDayValue = perDay === null ? 'none' : String(perDay)
  const perDayOptions = [
    ...LIMITS.map((count) => ({ value: String(count), label: t('{count} updates', { count }) })),
    ...(perDay !== null && !(LIMITS as readonly number[]).includes(perDay)
      ? [{ value: String(perDay), label: t('{count} updates', { count: perDay }) }]
      : []),
    { value: 'none', label: t('No limit') },
  ]
  const aiName = currentRuntime
    ? agentDisplayName(currentRuntime)
    : wiki.auto.runtimeId
      ? t('Not available')
      : t('None')
  const computerName = currentRuntime ? deviceLabelOf(currentRuntime) : t('None')
  const limitName = perDay === null ? t('No limit') : t('{count} updates', { count: perDay })
  const editable = wiki.canEdit && (!wiki.auto.on || wiki.auto.mine)
  const saving = save.isPending

  const toggle = (next: boolean) => {
    if (!next) {
      save.mutate({ on: false })

      return
    }
    const chosen = currentRuntime ?? own[0]

    if (!chosen) {
      toast.error(t('Choose one of your AIs first.'))

      return
    }
    save.mutate({ on: true, runtimeId: chosen.id })
  }
  const pickComputer = (deviceId: string) => {
    const candidates = own.filter((runtime) => deviceIdOf(runtime) === deviceId)
    const next =
      candidates.find((runtime) => runtime.provider === currentRuntime?.provider) ?? candidates[0]

    if (next && next.id !== currentRuntime?.id) save.mutate({ runtimeId: next.id })
  }

  return (
    <div className="mx-auto w-full max-w-[640px] px-6 pt-7 pb-12">
      <h1 className="text-[22px] leading-[1.25] font-bold tracking-[-0.01em] text-primary">
        {t('Wiki')}
      </h1>
      <p className="mt-1 mb-4 text-[15px] leading-[1.5] text-secondary">
        {t('It explains the project in chapters and keeps itself up to date.')}
      </p>
      <Button size="sm" onClick={() => openProjectWiki(teamId, projectId)}>
        <BookOpen aria-hidden className="size-4" />
        {t('Open Wiki')}
      </Button>
      <h2 className="mt-8 mb-1 text-[15px] leading-[1.3] font-semibold text-primary">
        {t('Automatic updates')}
      </h2>
      <Row
        title={t('Keep it up to date')}
        hint={t('When the main version changes, a task finishes or a decision is made.')}
      >
        {editable ? (
          <Switch
            checked={wiki.auto.on}
            onChange={toggle}
            saving={saving && save.variables?.on !== undefined}
            label={t('Keep it up to date')}
          />
        ) : (
          <span className="text-[13px] text-primary">{wiki.auto.on ? t('On') : t('Off')}</span>
        )}
      </Row>
      {wiki.auto.on && editable && (
        <>
          <Row title={t('Who writes')} hint={t('Uses the plan of whoever turned on updates.')}>
            <AppSelect
              size="sm"
              ariaLabel={t('Who writes')}
              value={currentRuntime?.id ?? ''}
              onValueChange={(runtimeId) => save.mutate({ runtimeId })}
              options={aiOptions}
              disabled={saving}
              className="min-w-0 max-w-[190px] shrink-0"
            />
          </Row>
          <Row title={t('Computer')} hint={t('If it is off, the update waits.')}>
            <AppSelect
              size="sm"
              ariaLabel={t('Computer')}
              value={currentDevice}
              onValueChange={pickComputer}
              options={computers}
              disabled={saving}
              className="min-w-0 max-w-[190px] shrink-0"
            />
          </Row>
          <Row title={t('Daily limit')} hint={t('Nearby changes become a single update.')}>
            <AppSelect
              size="sm"
              ariaLabel={t('Daily limit')}
              value={perDayValue}
              onValueChange={(value) =>
                save.mutate({ perDay: value === 'none' ? null : Number(value) })
              }
              options={perDayOptions}
              disabled={saving}
              className="min-w-0 max-w-[190px] shrink-0"
            />
          </Row>
        </>
      )}
      {wiki.auto.on && !editable && (
        <>
          <Row title={t('Who writes')} hint={t('Uses the plan of whoever turned on updates.')}>
            <span className="max-w-[190px] truncate text-[13px] text-primary">{aiName}</span>
          </Row>
          <Row title={t('Computer')} hint={t('If it is off, the update waits.')}>
            <span className="max-w-[190px] truncate text-[13px] text-primary">{computerName}</span>
          </Row>
          <Row title={t('Daily limit')} hint={t('Nearby changes become a single update.')}>
            <span className="text-[13px] text-primary">{limitName}</span>
          </Row>
        </>
      )}
      {!wiki.auto.on && (
        <p className="py-2 text-[12.5px] leading-[1.65] text-secondary">
          {t('The Wiki stays as it is until someone asks for an update.')}
        </p>
      )}
    </div>
  )
}
