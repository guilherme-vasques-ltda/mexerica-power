// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the Wiki book route adds its lines before the groups page */
import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { usePlugins } from '../plugins/queries'
import { placeTask } from '../projects/client'
import { decisionSourceOf } from '../projects/decision-navigation'
import { GroupWiki } from '../projects/GroupWiki'
import { openProjectList, openProjectPage } from '../projects/project-page'
import {
  useCapability,
  useProjectBotEnabled,
  useProjectCatalog,
  useProjectManagementEnabled,
  useProjectsAreaEnabled,
} from '../projects/queries'

import { ProjectTalk } from '../project-talk/ProjectTalk'

import { CaptainChat } from './CaptainChat'
import { CatalogStatus } from './CatalogStatus'
import { ExternalTaskDialog } from './ExternalTaskDialog'
import { GroupListView } from './GroupListView'
import { GroupView } from './GroupView'
import {
  ownsProjectBot,
  projectGroupsFilter,
  projectPlaceFilter,
  projectPlaceOf,
} from './home/address'
import { ProjectHome } from './home/ProjectHome'
import { SharedVault } from './home/SharedVault'
import { groupTasks, sinceLabel } from './model'
import { NativeTaskDialog } from './NativeTaskDialog'
import { ProjectDecisionSource } from './ProjectDecisionSource'
import { ProjectListView } from './ProjectListView'
import { linkedConnections, useExternalTasks, useNativeTasks, useProjectArea } from './useAreaData'
import { useAreaView } from './view-state'
import { ProjectWikiScreen, useProjectWikiPagesEnabled } from './wiki'
import { wikiPlaceOf } from './wiki/address'
import { askInNewJob } from './wiki/ask-in-new-job'
import '../plugins/plugins.css'
import './projects-area.css'

import type { ProjectChatHost } from './home/Chat'
import type { AreaTask } from './model'

/** A task's title as a short, editable quote in the draft. */
const quoted = (title: string) => (title.length > 120 ? `${title.slice(0, 119)}…` : title)

let wikiPromptSeq = 0
const nextWikiPromptNonce = () => Date.now() * 1000 + wikiPromptSeq++

type Props = {
  teamId: string
  /** `projectId`, a place inside it (see home/address.ts), or `projectId/groupId` (`loose` for
   *  tasks in no group). */
  filter: string | undefined
  onFilterChange: (filter: string) => void
  onOpenConversation: (sessionId: string) => void
  onOpenAgentChat: (prompt: string, options?: { send?: boolean; replace?: boolean }) => void
  /** What the chats of a project need from the workspace. */
  chatHost?: ProjectChatHost
}

/** The Projects area, only where the server offers it; an older one keeps Tasks as it was. */
export function ProjectsPage(props: Props) {
  const enabled = useProjectsAreaEnabled(props.teamId)
  const catalog = useProjectCatalog(props.teamId)
  const userId = useCurrentUser()?.id
  const decision = decisionSourceOf(props.filter)

  if (decision && userId) return <ProjectDecisionSource {...props} {...decision} userId={userId} />

  if (!enabled)
    return (
      <div className="projects-page">
        <CatalogStatus catalog={catalog} />
        {!catalog.loading && !catalog.failed && (
          <p className="projects-empty">{t('Projects are not available on this server yet.')}</p>
        )}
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
  chatHost = {},
}: Props) {
  const userId = useCurrentUser()?.id
  const hasBot = useProjectBotEnabled(teamId)
  const keepsWiki = useProjectWikiPagesEnabled(teamId)
  const hasIssues = useCapability(teamId, 'issues')
  const hasVault = useCapability(teamId, 'vault')
  const hasTalk = useCapability(teamId, 'talk')
  const catalog = useProjectCatalog(teamId)
  const { projects } = catalog
  const manage = useProjectManagementEnabled(teamId)
  const native = useNativeTasks(teamId)
  const external = useExternalTasks(teamId)
  const [projectId, groupKey] = (filter ?? '').split('/')
  const project = projects.find((item) => item.id === projectId)
  const { area, refetch } = useProjectArea(teamId, project?.id)
  const [now, setNow] = useState(() => Date.now())
  const [view, setView] = useAreaView()
  const [opened, setOpened] = useState<AreaTask | null>(null)
  const [chat, setChat] = useState<{ draft: string } | null>(null)
  const [wikiPrompt, setWikiPrompt] = useState<{ text: string; nonce: number } | null>(null)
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
    ...(native.byProject.get(id) ?? []),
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
          catalog={catalog}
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

  // Only a private project opens on its Bot, for who made it; every other one keeps the groups page.
  const ownsBot = ownsProjectBot(project, userId, hasBot)
  const wikiPlace = keepsWiki ? wikiPlaceOf(filter) : null

  if (wikiPlace)
    return (
      <>
        <ProjectWikiScreen
          key={`${userId ?? ''}:${teamId}:${project.id}`}
          teamId={teamId}
          userId={userId ?? ''}
          project={project}
          place={wikiPlace}
          tasks={tasksOf(project.id)}
          host={chatHost}
          onOpenConversation={onOpenConversation}
          onOpenTask={(task) => (task.sessionId ? onOpenConversation(task.sessionId) : act(task))}
          onLeave={() => onFilterChange(project.id)}
          onOpenSettings={() =>
            ownsBot
              ? onFilterChange(`${project.id}/context/wiki`)
              : openProjectPage(teamId, project.id)
          }
          onOpenNote={(note) =>
            onFilterChange(
              note?.kind === 'decision' && note.structured
                ? `${project.id}/wiki/${note.id}`
                : ownsBot
                  ? `${project.id}/context/wiki`
                  : `${project.id}/wiki`,
            )
          }
          onAsk={
            ownsBot
              ? (prefix) => {
                  setWikiPrompt({ text: prefix, nonce: nextWikiPromptNonce() })
                  onFilterChange(project.id)
                }
              : (prefix) => void askInNewJob(teamId, project, prefix, onOpenAgentChat)
          }
        />
        {detail}
      </>
    )

  const at = group ? undefined : projectPlaceOf(filter)
  const place = ownsBot ? at : undefined
  // A shared project opens on its one conversation, and its groups page sits one step further.
  const talks = hasTalk && project.visibility !== 'private'
  const toGroups = (next: string) =>
    onFilterChange((ownsBot || talks) && next === project.id ? projectGroupsFilter(next) : next)
  const captain = talkTo && (
    <button type="button" className="plugin-button" onClick={() => setChat({ draft: '' })}>
      {t('Talk to the captain')}
    </button>
  )

  if (place)
    return (
      <>
        <ProjectHome
          key={`${userId}:${teamId}:${project.id}`}
          teamId={teamId}
          project={project}
          place={place}
          tasks={tasksOf(project.id)}
          tasksSettled={native.settled && external.settled}
          host={chatHost}
          onNavigate={onFilterChange}
          onOpenConversation={onOpenConversation}
          onOpenExternal={act}
          pendingPrompt={wikiPrompt}
          onPromptConsumed={() => setWikiPrompt(null)}
          actions={
            talkTo && (
              <Button size="sm" variant="secondary" onClick={() => setChat({ draft: '' })}>
                {t('Talk to the captain')}
              </Button>
            )
          }
        />
        {detail}
        {sideChat}
      </>
    )

  if (at?.screen === 'vault' && hasVault)
    return (
      <SharedVault
        key={`${userId ?? ''}:${teamId}:${project.id}`}
        teamId={teamId}
        project={project}
        onBack={() => onFilterChange(project.id)}
      />
    )

  if (talks && !groupKey && at?.screen === 'chat')
    return (
      <ProjectTalk
        key={`${userId}:${teamId}:${project.id}`}
        teamId={teamId}
        project={project}
        onBack={() => onFilterChange('')}
        onTasks={() => onFilterChange(projectGroupsFilter(project.id))}
        onSettings={() => openProjectPage(teamId, project.id)}
        onChooseAi={() => chatHost.onOpenSettingsSection?.('workspace.computers')}
      />
    )

  // The maker of a private project has the issues beside its Bot instead.
  const issues =
    hasIssues && !ownsBot
      ? { open: at?.screen === 'issues', ...(at?.screen === 'issues' && { issueId: at.issueId }) }
      : undefined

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
          onNavigate={talks ? toGroups : onFilterChange}
          issues={issues}
          onOpenConversation={onOpenConversation}
          actions={
            <>
              {talks && (
                <Button size="sm" variant="secondary" onClick={() => onFilterChange(project.id)}>
                  {t('Back to the conversation')}
                </Button>
              )}
              <GroupWiki
                key={JSON.stringify([teamId, userId, project.id])}
                teamId={teamId}
                projectId={project.id}
                onNavigate={onFilterChange}
              />
              {hasVault && !ownsBot && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    onFilterChange(projectPlaceFilter(project.id, { screen: 'vault' }))
                  }
                >
                  {t('Vault')}
                </Button>
              )}
              {captain}
            </>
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
        // From a group, the project's name leads to its groups, one step up.
        onNavigate={toGroups}
        onMove={move}
        onOpenAgentChat={onOpenAgentChat}
      />
      {detail}
      {sideChat}
      {behind}
    </>
  )
}
