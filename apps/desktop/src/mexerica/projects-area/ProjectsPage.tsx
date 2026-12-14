// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, ChevronRight, FolderGit2, FolderOpen, Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { startNextTaskIn } from '../../lib/taskProjects'
import {
  createGroup,
  deleteGroup,
  loadArea,
  localProjectFolder,
  placeTask,
  renameGroup,
} from '../projects/client'
import { GROUP_NAME_MAX } from '../projects/area-contract'
import { useProjectsAreaEnabled, useServerProjects } from '../projects/queries'

import { ExternalTaskDialog } from './ExternalTaskDialog'
import { countStates, groupTasks } from './model'
import { GroupRow, StateSummary, TaskRow, countText, tasksText } from './parts'
import { areaKeys, useExternalTasks, useNativeTasks, useProjectArea } from './useAreaData'
import '../plugins/plugins.css'
import './projects-area.css'

import type { AreaTask } from './model'
import type { ServerProject } from '../projects/contract'

type Props = {
  teamId: string
  /** `projectId`, or `projectId/groupId` (`loose` for tasks in no group). */
  filter: string | undefined
  onFilterChange: (filter: string) => void
  onOpenConversation: (sessionId: string) => void
  onOpenAgentChat: (prompt: string, options?: { send?: boolean }) => void
}

function Crumbs({
  project,
  group,
  onNavigate,
}: {
  project?: ServerProject
  group?: string
  onNavigate: (filter: string) => void
}) {
  return (
    <nav className="projects-crumbs" aria-label={t('Projects')}>
      <FolderOpen aria-hidden className="size-4 text-tertiary" />
      <button type="button" onClick={() => onNavigate('')}>
        {t('Projects')}
      </button>
      {project && (
        <>
          <ChevronRight aria-hidden className="size-3.5 text-tertiary" />
          <button type="button" onClick={() => onNavigate(project.id)}>
            {project.name}
          </button>
        </>
      )}
      {group && (
        <>
          <ChevronRight aria-hidden className="size-3.5 text-tertiary" />
          <span>{group}</span>
        </>
      )}
    </nav>
  )
}

function NameDialog({
  title,
  initial,
  onSave,
  onClose,
}: {
  title: string
  initial: string
  onSave: (name: string) => Promise<unknown>
  onClose: () => void
}) {
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  const valid = name.trim().length > 0 && name.trim().length <= GROUP_NAME_MAX

  return (
    <Modal open onClose={onClose} title={title}>
      <form
        className="space-y-4 p-5"
        onSubmit={(event) => {
          event.preventDefault()
          if (!valid || busy) return
          setBusy(true)
          void onSave(name.trim())
            .then(onClose)
            .catch((error: unknown) => toast.apiError(t('Could not save the group'), error))
            .finally(() => setBusy(false))
        }}
      >
        <label className="block text-sm">
          <span className="mb-1.5 block text-tertiary">{t('Group name')}</span>
          <input
            autoFocus
            className="projects-input"
            value={name}
            maxLength={GROUP_NAME_MAX}
            placeholder={t('For example: Front end refactor')}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" type="button" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" type="submit" disabled={!valid || busy}>
            {t('Save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** The Projects area, only where the server offers it; an older one keeps Tasks as it was. */
export function ProjectsPage(props: Props) {
  const enabled = useProjectsAreaEnabled(props.teamId)

  if (!enabled)
    return (
      <div className="projects-page">
        <p className="projects-empty">{t('Projects are not available on this server yet.')}</p>
      </div>
    )

  return <ProjectsArea {...props} />
}

function ProjectsArea({
  teamId,
  filter,
  onFilterChange,
  onOpenConversation,
  onOpenAgentChat,
}: Props) {
  const userId = useCurrentUser()?.id ?? ''
  const client = useQueryClient(queryClient)
  const projects = useServerProjects(teamId)
  const native = useNativeTasks(teamId)
  const [projectId, groupKey] = (filter ?? '').split('/')
  const project = projects.find((item) => item.id === projectId)
  const external = useExternalTasks(teamId)
  const { area, refetch } = useProjectArea(teamId, project?.id)
  const areas = useQueries(
    {
      queries: projects.map((item) => ({
        queryKey: areaKeys.area(teamId, userId, item.id),
        queryFn: () => loadArea(teamId, item.id),
        enabled: Boolean(userId) && !project,
        staleTime: 30_000,
      })),
    },
    queryClient,
  )
  const [now, setNow] = useState(() => Date.now())
  const [dialog, setDialog] = useState<
    { kind: 'new' } | { kind: 'rename' } | { kind: 'delete' } | null
  >(null)
  const [opened, setOpened] = useState<AreaTask | null>(null)
  const [ask, setAsk] = useState('')

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)

    return () => clearInterval(timer)
  }, [])

  const tasksOf = (id: string) => [...(native.get(id) ?? []), ...(external.byProject.get(id) ?? [])]
  const reload = () =>
    client.invalidateQueries({ queryKey: areaKeys.area(teamId, userId, project?.id ?? '') })
  const act = (task: AreaTask) => {
    if (task.source === 'native' && task.sessionId) onOpenConversation(task.sessionId)
    else setOpened(task)
  }
  const move = (task: AreaTask, groupId: string | null) => {
    if (!project) return
    void placeTask(teamId, project.id, task.ref, groupId)
      .then(reload)
      .catch((error: unknown) => toast.apiError(t('Could not move the task'), error))
  }

  if (!project) {
    return (
      <div className="projects-page">
        <Crumbs onNavigate={onFilterChange} />
        <header className="projects-head">
          <h1>{t('Projects')}</h1>
          <span className="text-sm text-tertiary">
            {projects.length === 1
              ? t('1 project')
              : t('{count} projects', { count: projects.length })}
          </span>
        </header>
        {projects.length === 0 && (
          <p className="projects-empty">{t('No projects yet. Create one in Tasks.')}</p>
        )}
        <div className="projects-card">
          {projects.map((item, index) => {
            const tasks = tasksOf(item.id)
            const counts = countStates(tasks)
            const groups = areas[index]?.data?.groups.length ?? 0

            return (
              <button
                key={item.id}
                type="button"
                className="projects-row"
                onClick={() => onFilterChange(item.id)}
              >
                <span className="projects-icon">
                  <FolderGit2 aria-hidden className="size-5" />
                </span>
                <span className="projects-row-main">
                  <strong>{item.name}</strong>
                  <span className="projects-row-meta">
                    <span>
                      {groups === 1 ? t('1 group') : t('{count} groups', { count: groups })}
                    </span>
                    <span>{countText('working', counts.working)}</span>
                    <span data-urgent={counts.waiting > 0 || undefined}>
                      {countText('waiting', counts.waiting)}
                    </span>
                  </span>
                </span>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-tertiary" />
              </button>
            )
          })}
        </div>
        {external.failed && (
          <p className="projects-note">{t('Could not read the linked Capy project right now.')}</p>
        )}
      </div>
    )
  }

  const views = groupTasks(tasksOf(project.id), area)
  const group = groupKey ? views.find((view) => (view.id ?? 'loose') === groupKey) : undefined

  if (!group) {
    return (
      <div className="projects-page">
        <Crumbs project={project} onNavigate={onFilterChange} />
        <header className="projects-head">
          <h1>{project.name}</h1>
          <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'new' })}>
            <Plus aria-hidden className="size-4" />
            {t('New group')}
          </Button>
        </header>
        <div className="projects-card">
          {views
            .filter((view) => view.id !== null || view.tasks.length > 0)
            .map((view) => (
              <GroupRow
                key={view.id ?? 'loose'}
                group={view}
                onOpen={() => onFilterChange(`${project.id}/${view.id ?? 'loose'}`)}
              />
            ))}
        </div>
        {views.every((view) => view.tasks.length === 0) && (
          <p className="projects-empty">{t('No tasks in this project yet.')}</p>
        )}
        {dialog?.kind === 'new' && (
          <NameDialog
            title={t('New group')}
            initial=""
            onClose={() => setDialog(null)}
            onSave={(name) => createGroup(teamId, project.id, name).then(() => refetch())}
          />
        )}
      </div>
    )
  }

  const send = () => {
    const text = ask.trim()

    if (!text) return
    localProjectFolder(teamId, project.folder).then(
      (path) => {
        startNextTaskIn(teamId, path, project.name, project.id, group.id ?? undefined)
        onOpenAgentChat(text, { send: true })
        setAsk('')
      },
      (error: unknown) => toast.apiError(t('Could not open the project'), error),
    )
  }

  return (
    <div className="projects-page">
      <Crumbs project={project} group={group.name} onNavigate={onFilterChange} />
      <header className="projects-head">
        <h1>{group.name}</h1>
        <span className="projects-head-actions">
          {group.id && (
            <>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('Rename group')}
                onClick={() => setDialog({ kind: 'rename' })}
              >
                <Pencil aria-hidden className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('Delete group')}
                onClick={() => setDialog({ kind: 'delete' })}
              >
                <Trash2 aria-hidden className="size-4" />
              </Button>
            </>
          )}
          <span className="text-sm text-tertiary">{tasksText(group.tasks.length)}</span>
        </span>
      </header>
      <StateSummary counts={countStates(group.tasks)} />
      <form
        className="projects-ask"
        onSubmit={(event) => {
          event.preventDefault()
          send()
        }}
      >
        <input
          aria-label={t('What do you want to do?')}
          placeholder={t('What do you want to do?')}
          value={ask}
          maxLength={8000}
          onChange={(event) => setAsk(event.target.value)}
        />
        <button type="submit" className="plugin-button primary" disabled={!ask.trim()}>
          <ArrowUp aria-hidden className="size-4" />
          {t('Ask')}
        </button>
      </form>
      {group.tasks.length === 0 ? (
        <p className="projects-empty">{t('No tasks in this group yet.')}</p>
      ) : (
        <ol className="projects-card projects-tasks">
          {group.tasks.map((task) => (
            <TaskRow
              key={task.ref}
              task={task}
              groups={views}
              currentGroup={group.id}
              onAct={act}
              onMove={move}
              now={now}
            />
          ))}
        </ol>
      )}
      {dialog?.kind === 'rename' && group.id && (
        <NameDialog
          title={t('Rename group')}
          initial={group.name}
          onClose={() => setDialog(null)}
          onSave={(name) => renameGroup(teamId, project.id, group.id!, name).then(() => refetch())}
        />
      )}
      {dialog?.kind === 'delete' && group.id && (
        <Modal open onClose={() => setDialog(null)} title={t('Delete group')}>
          <div className="space-y-4 p-5 text-sm">
            <p>{t('The tasks stay; they go back to Loose. Nothing is stopped or sent.')}</p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setDialog(null)}>
                {t('Cancel')}
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() =>
                  void deleteGroup(teamId, project.id, group.id!)
                    .then(() => {
                      setDialog(null)
                      onFilterChange(project.id)

                      return refetch()
                    })
                    .catch((error: unknown) =>
                      toast.apiError(t('Could not delete the group'), error),
                    )
                }
              >
                {t('Delete group')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {opened?.connectionId && opened.threadId && (
        <ExternalTaskDialog
          teamId={teamId}
          connectionId={opened.connectionId}
          threadId={opened.threadId}
          title={opened.title}
          onClose={() => setOpened(null)}
        />
      )}
    </div>
  )
}
