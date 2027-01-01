// A project opens on the chat of its own Bot (MEP-1974), with its Trabalhos beside it and its
// settings over both. In a narrow window the chat and the Trabalhos are a screen each.
import { useQuery } from '@tanstack/react-query'
import { useLayoutEffect, useRef, useState } from 'react'

import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { ProjectIssuesArea } from '../../project-issues/ProjectIssuesArea'
import { projectBotQuery, useCapability } from '../../projects/queries'

import { isSettingsPlace, placeWithin, projectGroupsFilter, projectPlaceFilter } from './address'
import { projectPanel } from './panel-preference'
import { ProjectChat } from './ProjectChat'
import { ProjectSettings } from './ProjectSettings'
import { workIdOf } from './projectWork'
import { useIssuesWay } from './useIssuesWay'
import { useProjectWork } from './useProjectWork'
import { WorkPanel } from './WorkPanel'
import './project-home.css'

import type { AgentPromptSeed } from '../../../components/agent/panel/model'
import type { ServerProject } from '../../projects/contract'
import type { WorkListHandle } from '../../work-tree/WorkList'
import type { AreaTask } from '../model'
import type { ProjectPlace, SettingsPlace } from './address'
import type { ProjectChatHost } from './Chat'
import type { ReactNode } from 'react'

type Props = {
  teamId: string
  project: ServerProject
  place: ProjectPlace
  tasks: AreaTask[]
  tasksSettled: boolean
  host: ProjectChatHost
  onNavigate: (filter: string) => void
  onOpenConversation: (sessionId: string) => void
  /** Work kept in another service opens its own details, not a chat here. */
  onOpenExternal: (task: AreaTask) => void
  actions?: ReactNode
  /** A prompt another screen left for the project's chat, such as a Wiki question. */
  pendingPrompt?: AgentPromptSeed | null
  onPromptConsumed?: () => void
}

/** Under this width the panel is a screen of its own, as in project-home.css. */
const NARROW = 760

/** Focus that went away with what was pressed. */
const focusLost = () =>
  !document.activeElement ||
  document.activeElement === document.body ||
  Boolean(document.activeElement.closest('[inert], [hidden], .project-home-narrow'))

/** The last place of each kind: the settings open over the chat, and each stays as it was left. */
function usePlaces(projectId: string, place: ProjectPlace) {
  const [settings, keepSettings] = useState<SettingsPlace>()
  const [under, keepUnder] = useState<ProjectPlace>({ screen: 'chat' })
  const moved = (from: ProjectPlace | undefined) =>
    !from || projectPlaceFilter(projectId, from) !== projectPlaceFilter(projectId, place)

  if (isSettingsPlace(place)) {
    if (moved(settings)) keepSettings(place)
  } else if (place.screen !== 'issues' && moved(under)) keepUnder(place)

  return { settings, under }
}

export function ProjectHome({
  teamId,
  project,
  place,
  tasks,
  tasksSettled,
  host,
  onNavigate,
  onOpenConversation,
  onOpenExternal,
  actions,
  pendingPrompt,
  onPromptConsumed,
}: Props) {
  const userId = useCurrentUser()?.id ?? ''
  const opened = useQuery(
    { ...projectBotQuery(teamId, userId, project.id), enabled: Boolean(userId) },
    queryClient,
  )
  // Until its person names it, the Agent has the project's own name.
  const bot = opened.data && {
    ...opened.data,
    name: opened.data.name === project.name ? t('Bot of the project') : opened.data.name,
  }
  const nodes = useProjectWork(teamId, tasks, bot)
  const { settings, under } = usePlaces(project.id, place)
  const inSettings = isSettingsPlace(place)
  const hasIssues = useCapability(teamId, 'issues')
  const at = placeWithin(place, tasks, hasIssues)
  const issues = at.screen === 'issues' ? at : undefined
  const covered = inSettings || Boolean(issues)
  const root = useRef<HTMLDivElement>(null)
  const go = (next: ProjectPlace) => onNavigate(projectPlaceFilter(project.id, next))
  const way = useIssuesWay(root, Boolean(issues), go)
  const shown = placeWithin(under, [...tasks, ...way.started])
  const workId = shown.screen === 'work' ? shown.sessionId : undefined
  // The address of the list itself shows it, whatever was closed before.
  const listed = shown.screen === 'work' && !workId
  const panelOpen = projectPanel.use() || listed
  // Absent while the panel is closed or shows the issues.
  const [list, setList] = useState<WorkListHandle | null>(null)
  const back = useRef<HTMLButtonElement>(null)
  const gear = useRef<HTMLButtonElement>(null)
  const reopen = useRef<HTMLButtonElement>(null)
  const was = useRef({ inSettings, panelOpen })
  const openWork = (id: string) => {
    const task = tasks.find((item) => workIdOf(item) === id)

    if (task?.sessionId) go({ screen: 'work', sessionId: task.sessionId })
    else if (task) onOpenExternal(task)
  }

  // The keyboard goes to the way back.
  useLayoutEffect(() => {
    const before = was.current

    was.current = { inSettings, panelOpen }
    if (!focusLost()) return
    if (inSettings !== before.inSettings) (inSettings ? back : gear).current?.focus()
    else if (panelOpen !== before.panelOpen) (panelOpen ? gear : reopen).current?.focus()
  }, [inSettings, panelOpen])

  return (
    <div
      ref={root}
      className="project-home"
      data-front={listed ? 'side' : 'chat'}
      data-panel={panelOpen}
    >
      <section
        className="project-home-chat"
        aria-label={project.name}
        data-covered={covered}
        inert={covered}
      >
        <ProjectChat
          teamId={teamId}
          project={project}
          tasks={tasks}
          nodes={nodes}
          host={host}
          bot={bot}
          error={opened.error}
          retry={() => void opened.refetch()}
          workId={workId}
          panelOpen={panelOpen}
          panelRef={reopen}
          onProject={() => go({ screen: 'chat' })}
          onLeave={() => (workId ? go({ screen: 'work' }) : onNavigate(''))}
          onOpenWork={openWork}
          onShowWork={list?.show}
          onPanel={() => {
            if ((root.current?.clientWidth ?? 0) < NARROW) go({ screen: 'work' })
            else projectPanel.set(true)
          }}
          onSettings={() => go({ screen: 'settings' })}
          onOpenConversation={onOpenConversation}
          pendingPrompt={pendingPrompt}
          onPromptConsumed={onPromptConsumed}
        />
      </section>
      {panelOpen && (
        <aside
          className="project-home-side"
          aria-label={t('Tasks')}
          data-covered={covered}
          inert={covered}
        >
          <WorkPanel
            teamId={teamId}
            userId={userId}
            project={project}
            nodes={nodes}
            settled={tasksSettled}
            openId={workId}
            covered={covered}
            onOpenIssues={way.openIssues}
            onOpenTask={way.openTask}
            listRef={setList}
            settingsRef={gear}
            onOpen={(id) => {
              // Reached by its address with the panel closed, the list stays beside what it opens.
              projectPanel.set(true)
              openWork(id)
            }}
            onSettings={() => go({ screen: 'settings' })}
            onBack={() => go({ screen: 'chat' })}
            onClose={() => {
              projectPanel.set(false)
              if (listed) go({ screen: 'chat' })
            }}
          />
        </aside>
      )}
      {issues && (
        <ProjectIssuesArea
          teamId={teamId}
          projectId={project.id}
          projectName={project.name}
          issueId={issues.issueId ?? null}
          onIssueChange={(id) => go({ screen: 'issues', issueId: id ?? undefined })}
          onBack={() => go(under)}
          onOpenTask={way.openTask}
        />
      )}
      {settings && (
        <ProjectSettings
          teamId={teamId}
          project={project}
          bot={opened.data}
          place={settings}
          hidden={!inSettings}
          actions={actions}
          backRef={back}
          onGo={go}
          onBack={() => go(under)}
          onGroups={() => onNavigate(projectGroupsFilter(project.id))}
          onRemoved={() => onNavigate('')}
          onOpenConversation={onOpenConversation}
        />
      )}
    </div>
  )
}
