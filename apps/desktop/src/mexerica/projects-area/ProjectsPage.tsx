// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { usePlugins } from '../plugins/queries'
import { placeTask } from '../projects/client'
import { openProjectList } from '../projects/project-page'
import {
  useProjectManagementEnabled,
  useProjectsAreaEnabled,
  useServerProjects,
} from '../projects/queries'

import { CaptainChat } from './CaptainChat'
import { useDeliverablesEnabled } from './deliverables/queries'
import { ExternalTaskDialog } from './ExternalTaskDialog'
import { GroupListView } from './GroupListView'
import { GroupView } from './GroupView'
import { groupTasks, sinceLabel } from './model'
import { NativeTaskDialog } from './NativeTaskDialog'
import { ProjectListView } from './ProjectListView'
import { linkedConnections, useExternalTasks, useNativeTasks, useProjectArea } from './useAreaData'
import { useAreaView } from './view-state'
import '../plugins/plugins.css'
import './projects-area.css'

import type { AreaTask } from './model'

/** A task's title as a short, editable quote in the draft. */
const quoted = (title: string) => (title.length > 120 ? `${title.slice(0, 119)}…` : title)

type Props = {
  teamId: string
  /** `projectId`, or `projectId/groupId` (`loose` for tasks in no group). */
  filter: string | undefined
  onFilterChange: (filter: string) => void
  onOpenConversation: (sessionId: string) => void
  onOpenAgentChat: (prompt: string, options?: { send?: boolean }) => void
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

/** Project → Group → Task, from the address: nothing, a project, or a project and a group. */
function ProjectsArea({
  teamId,
  filter,
  onFilterChange,
  onOpenConversation,
  onOpenAgentChat,
}: Props) {
  const projects = useServerProjects(teamId)
  const manage = useProjectManagementEnabled(teamId)
  const deliverables = useDeliverablesEnabled(teamId)
  const native = useNativeTasks(teamId)
  const external = useExternalTasks(teamId)
  const [projectId, groupKey] = (filter ?? '').split('/')
  const project = projects.find((item) => item.id === projectId)
  const { area, refetch } = useProjectArea(teamId, project?.id)
  const [now, setNow] = useState(() => Date.now())
  const [view, setView] = useAreaView()
  const [opened, setOpened] = useState<AreaTask | null>(null)
  const [chat, setChat] = useState<{ draft: string } | null>(null)
  const plugins = usePlugins(teamId).data
  // The side chat needs a server that offers it and a Capy project linked to this one.
  const talkTo =
    project && plugins?.features?.includes('captainChat')
      ? linkedConnections(plugins.destinations, project.id)[0]
      : undefined

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)

    return () => clearInterval(timer)
  }, [])

  const tasksOf = (id: string): AreaTask[] => [
    ...(native.get(id) ?? []),
    ...(external.byProject.get(id) ?? []),
  ]

  // The first click only opens the task: its details and actions, in this page.
  const act = setOpened
  const close = () => setOpened(null)
  const detail =
    opened?.source === 'native' && opened.sessionId ? (
      <NativeTaskDialog
        teamId={teamId}
        task={opened}
        onOpenConversation={onOpenConversation}
        onClose={close}
      />
    ) : (
      opened?.connectionId &&
      opened.threadId && (
        <ExternalTaskDialog
          teamId={teamId}
          connectionId={opened.connectionId}
          threadId={opened.threadId}
          title={opened.title}
          onClose={close}
          {...(talkTo && {
            onTalk: () => {
              setChat({ draft: t('About “{title}”: ', { title: quoted(opened.title) }) })
              close()
            },
          })}
        />
      )
    )

  const sideChat = chat && talkTo && (
    <CaptainChat
      key={talkTo.id}
      teamId={teamId}
      connectionId={talkTo.id}
      draft={chat.draft}
      onClose={() => setChat(null)}
    />
  )

  // Work from Capy read a while ago stays on screen, said discreetly, never dropped.
  const behind = external.behindSince !== undefined && (
    <p className="projects-note" role="status">
      {external.behindSince
        ? t('Capy: last read {when}. Trying again soon.', {
            when: sinceLabel(external.behindSince, now),
          })
        : t('Capy: showing the last read. Trying again soon.')}
    </p>
  )

  if (!project)
    return (
      <>
        <ProjectListView
          teamId={teamId}
          projects={projects}
          tasksOf={tasksOf}
          externalFailed={external.failed}
          onNavigate={onFilterChange}
          onManage={manage ? () => openProjectList(teamId) : undefined}
        />
        {behind}
      </>
    )
  const views = groupTasks(tasksOf(project.id), area)
  const move = (task: AreaTask, groupId: string | null) =>
    void placeTask(teamId, project.id, task.ref, groupId)
      .then(() => refetch())
      .catch((error: unknown) => toast.apiError(t('Could not move the task'), error))
  const group = groupKey ? views.find((view) => (view.id ?? 'loose') === groupKey) : undefined

  if (!group)
    return (
      <>
        <GroupListView
          teamId={teamId}
          project={project}
          views={views}
          view={view}
          onView={setView}
          now={now}
          onAct={act}
          onMove={move}
          onChanged={refetch}
          onNavigate={onFilterChange}
          actions={
            talkTo && (
              <button
                type="button"
                className="plugin-button"
                onClick={() => setChat({ draft: '' })}
              >
                {t('Talk to the captain')}
              </button>
            )
          }
        />
        {detail}
        {sideChat}
        {behind}
      </>
    )

  return (
    <>
      <GroupView
        teamId={teamId}
        project={project}
        group={group}
        views={views}
        view={view}
        onView={setView}
        now={now}
        onAct={act}
        onChanged={refetch}
        onNavigate={onFilterChange}
        onMove={move}
        onOpenAgentChat={onOpenAgentChat}
        deliverables={deliverables}
      />
      {detail}
      {sideChat}
      {behind}
    </>
  )
}
