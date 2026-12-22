// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { locale, t } from '../../i18n'

import { ReadStatus } from './Controls'
import { MemoryHealth } from './MemoryHealth'
import { centerKey, useCenterRead, useCenterWrite } from './queries'

import type { CenterCommand, PreferenceChange, Preferences } from './contract'
import type { Owner } from './queries'
import type { AgentConversation } from '../../api'

type Configure = Extract<CenterCommand, { op: 'configure' }>
type TaskListItem = AgentConversation & {
  generalAccess?: string
  participantIds?: string[]
  originChannelIds?: string[]
  webhookId?: string
  delegation?: unknown
}

// The server also checks linked threads and current access at write time.
function privateTask(task: TaskListItem, owner: Owner) {
  if (!task.isOwner || task.owner?.id !== owner.userId || task.teamId !== owner.teamId) return false
  if (
    task.kind ||
    task.group ||
    task.external ||
    task.archivedAt ||
    task.parentSessionId ||
    task.avatar !== undefined
  )
    return false

  return privateAudience(task)
}

function privateAudience(task: TaskListItem) {
  if (task.generalAccess !== 'none' || task.participantIds?.length || task.originChannelIds?.length)
    return false
  if (
    task.linkedResources?.some(
      (resource) => resource.provider === 'slack' || resource.provider === 'discord',
    ) ||
    task.activitySource?.linkedSlackThread ||
    task.triggerRun ||
    task.webhookId ||
    task.delegation
  )
    return false

  return !task.activitySource || ['unknown', 'nuphos'].includes(task.activitySource.origin)
}

type TaskProps = {
  owner: Owner
  settings: Preferences
  pending: boolean
  update: (change: PreferenceChange) => void
}

function TaskPicker({ owner, settings, pending, update }: TaskProps) {
  const [picked, setPicked] = useState('')
  const tasks = useInfiniteQuery({
    queryKey: [...centerKey(owner), 'tasks'],
    queryFn: async ({ pageParam }) => {
      const page = await window.api.agentListConversations(owner.teamId, {
        scope: 'mine',
        archived: 'exclude',
        limit: 50,
        cursor: pageParam,
      })

      return {
        next: page.hasMore ? page.nextCursor : null,
        options: page.conversations
          .filter((task) => privateTask(task, owner))
          .map((task) => ({
            value: task.sessionId,
            label: task.title.trim() || t('Untitled task'),
            description: new Date(task.lastActiveAt).toLocaleString(locale),
          })),
      }
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next ?? undefined,
    networkMode: 'always',
    gcTime: 0,
    staleTime: 0,
    retry: false,
  })
  const options = tasks.isError ? [] : (tasks.data?.pages.flatMap((page) => page.options) ?? [])
  const selected = options.find((option) => option.value === picked)
  const controls = [
    {
      key: 'ignoreSource',
      label: t('Block source'),
      ids: settings.ignoredSources,
      title: t('Blocked sources'),
    },
    {
      key: 'temporaryTask',
      label: t('Make temporary'),
      ids: settings.temporaryTasks,
      title: t('Temporary tasks'),
    },
  ] as const

  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h3 className="font-semibold">{t('Private tasks')}</h3>
        <p className="text-secondary">
          {t(
            'Temporary tasks cannot save or recall memories. Blocking a source also hides its memories in other tasks.',
          )}
        </p>
      </div>
      {tasks.isError || !tasks.data ? (
        <ReadStatus query={tasks} />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <AppSelect
            size="sm"
            className="min-w-0 grow basis-52"
            ariaLabel={t('Private task')}
            options={options}
            value={selected?.value ?? ''}
            onValueChange={setPicked}
            disabled={pending || !options.length}
            placeholder={options.length ? t('Choose a task') : t('No private tasks found')}
          />
          {controls.map(({ key, label, ids }) => (
            <Button
              size="sm"
              variant="secondary"
              key={key}
              disabled={!selected || pending || ids.includes(picked) || ids.length >= 100}
              onClick={() => update({ [key]: { id: picked, enabled: true } })}
            >
              {label}
            </Button>
          ))}
          {tasks.hasNextPage && (
            <Button
              size="xs"
              variant="ghost"
              disabled={tasks.isFetchingNextPage}
              onClick={() => void tasks.fetchNextPage()}
            >
              {t('Load more')}
            </Button>
          )}
        </div>
      )}
      {controls.map(
        ({ key, title, ids }) =>
          ids.length > 0 && (
            <div key={key}>
              <h4 className="mb-1 text-xs font-medium text-secondary">
                {title} · {ids.length}/100
              </h4>
              {ids.map((id) => (
                <div
                  key={id}
                  className="flex items-center justify-between gap-2 border-t border-line-control/60 py-1.5"
                >
                  <span className="truncate" title={id}>
                    {options.find((option) => option.value === id)?.label ?? id}
                  </span>
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => update({ [key]: { id, enabled: false } })}
                  >
                    {t('Undo')}
                  </Button>
                </div>
              ))}
            </div>
          ),
      )}
    </section>
  )
}

export function MemoryPreferences({ owner }: { owner: Owner }) {
  const query = useCenterRead(owner, { op: 'settings' })
  const write = useCenterWrite<Configure>(owner)
  const settings = query.data

  if (!settings || query.isError) return <ReadStatus query={query} />
  const update = (change: PreferenceChange) =>
    write.mutate({ op: 'configure', revision: settings.revision, change })
  const controls = [
    {
      key: 'paused',
      label: t('Pause personal memory'),
      description: t(
        'Stop saving, recall and reviews for your account in this team. You can still manage saved memories.',
      ),
    },
    {
      key: 'reviewEnabled',
      label: t('Periodic reviews'),
      description: t(
        'Suggest updates to personal memories. You decide which changes to apply in Reviews.',
      ),
    },
  ] as const

  return (
    <>
      <div className="divide-y divide-line-control/60 rounded-xl border border-line-control/60 px-4">
        {controls.map(({ key, label, description }) => (
          <div className="flex items-center justify-between gap-4 py-3" key={key}>
            <div className="space-y-1">
              <h3 className="font-semibold">{label}</h3>
              <p className="text-secondary">{description}</p>
            </div>
            <Switch
              label={label}
              checked={settings[key]}
              disabled={write.isPending}
              onChange={(value) => update({ [key]: value })}
            />
          </div>
        ))}
      </div>
      <MemoryHealth
        status={settings.semantic?.status}
        shelfLife={settings.shelfLife}
        checks={settings.checks}
      />
      <TaskPicker owner={owner} settings={settings} pending={write.isPending} update={update} />
    </>
  )
}
