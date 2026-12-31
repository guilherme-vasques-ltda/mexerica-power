// A project opens on the chat of its own Bot (MEP-1974), with its Trabalhos and its context beside
// it. In a narrow window each is a screen of its own, and Back goes up one step at a time. Beside
// each other, the chat's Back is the chat's own: from a Trabalho to the Bot, from the Bot to Projects.
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Folder, FolderGit2, PanelRight } from 'lucide-react'
import { useState } from 'react'

import { ChatIcon } from '../../../components/channels/channelParts'
import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { ProjectError } from '../../projects/client'
import { openProjectPage } from '../../projects/project-page'
import { projectBotQuery } from '../../projects/queries'

import { placeAbove, placeWithin, projectGroupsFilter, projectPlaceFilter } from './address'
import { Chat } from './Chat'
import { ContextPanel } from './ContextPanel'
import { ProjectRuleReceipt } from './RequestRules'
import { WorkPanel } from './WorkPanel'
import './project-home.css'

import type { AgentPromptSeed } from '../../../components/agent/panel/model'
import type { ProjectBot } from '../../../../shared/mexerica/project-home'
import type { ServerProject } from '../../projects/contract'
import type { AreaTask } from '../model'
import type { ProjectPlace } from './address'
import type { ProjectChatHost } from './Chat'
import type { ReactNode } from 'react'

type Props = {
  teamId: string
  project: ServerProject
  place: ProjectPlace
  tasks: AreaTask[]
  tasksSettled: boolean
  now: number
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

/** A project with no repository is a plain folder. */
function ProjectIcon({ project, className }: { project: ServerProject; className: string }) {
  const Icon = project.repos.length ? FolderGit2 : Folder

  return <Icon aria-hidden className={className} />
}

export function ProjectHome(props: Props) {
  const { teamId, project, tasks, now, onNavigate, actions } = props
  const place = placeWithin(props.place, tasks)
  const userId = useCurrentUser()?.id ?? ''
  const opened = useQuery(
    { ...projectBotQuery(teamId, userId, project.id), enabled: Boolean(userId) },
    queryClient,
  )
  const go = (next: ProjectPlace) => onNavigate(projectPlaceFilter(project.id, next))
  const above = placeAbove(place)
  const workId = place.screen === 'work' ? place.sessionId : undefined
  // The chat alone, or a Trabalho's chat, takes the narrow window; a list takes it otherwise.
  const front = place.screen === 'chat' || workId ? 'chat' : 'side'
  const side = place.screen === 'context' ? 'context' : 'work'
  // Stays open behind the tasks, so what is being written there is not lost.
  const [context, keepContext] = useState(place.screen === 'context' ? place : undefined)

  if (place.screen === 'context' && (place.tab !== context?.tab || place.ruleId !== context.ruleId))
    keepContext(place)

  return (
    <div className="project-home" data-front={front}>
      <section className="project-home-chat" aria-label={project.name}>
        <ProjectChat
          {...props}
          bot={opened.data}
          error={opened.error}
          retry={() => void opened.refetch()}
          workId={workId}
          onBack={() => (workId ? go({ screen: 'work' }) : onNavigate(''))}
          onPanel={() => go({ screen: 'work' })}
        />
      </section>
      <aside className="project-home-side" aria-label={t('Project sections')}>
        <header className="project-home-bar">
          <IconButton
            label={t('Back')}
            className="project-home-narrow"
            icon={<ArrowLeft aria-hidden className="rtl:rotate-180" />}
            onClick={() => above && go(above)}
          />
          <div className="projects-switch" role="group" aria-label={t('Project sections')}>
            <button
              type="button"
              aria-pressed={side === 'work'}
              onClick={() => side !== 'work' && go({ screen: 'work' })}
            >
              {t('Tasks')}
            </button>
            <button
              type="button"
              aria-pressed={side === 'context'}
              onClick={() =>
                side !== 'context' && go(context ?? { screen: 'context', tab: 'overview' })
              }
            >
              {t('Context')}
            </button>
          </div>
        </header>
        <p className="project-home-narrow project-home-name">
          <ProjectIcon project={project} className="size-3 shrink-0" />
          <span>{project.name}</span>
        </p>
        <div className="project-home-panel" hidden={side !== 'work'}>
          <WorkPanel
            teamId={teamId}
            projectId={project.id}
            visible={side === 'work'}
            settled={props.tasksSettled}
            tasks={tasks}
            openId={workId}
            now={now}
            onOpen={(task) =>
              task.sessionId
                ? go({ screen: 'work', sessionId: task.sessionId })
                : props.onOpenExternal(task)
            }
            onGroups={() => onNavigate(projectGroupsFilter(project.id))}
            actions={actions}
          />
        </div>
        {context && (
          <div className="project-home-panel" hidden={side !== 'context'}>
            <ContextPanel
              teamId={teamId}
              project={project}
              tab={context.tab}
              ruleId={context.ruleId}
              onGo={(tab, ruleId) => go({ screen: 'context', tab, ...(ruleId ? { ruleId } : {}) })}
            />
          </div>
        )}
      </aside>
    </div>
  )
}

/** The Bot's chat, kept as it was under the chat of the Trabalho opened over it. */
function ProjectChat({
  teamId,
  project,
  tasks,
  host,
  bot,
  error,
  retry,
  workId,
  onBack,
  onPanel,
  onOpenConversation,
  pendingPrompt,
  onPromptConsumed,
}: Props & {
  bot: ProjectBot | undefined
  error: unknown
  retry: () => void
  workId: string | undefined
  onBack: () => void
  onPanel: () => void
}) {
  const work = workId ? tasks.find((task) => task.sessionId === workId) : undefined
  const withRepos = project.repos.some((repo) => repo.useWithBots !== false)
  const chat = (sessionId: string, onLeft: () => void) => (
    <Chat
      key={sessionId}
      teamId={teamId}
      sessionId={sessionId}
      host={host}
      onOpenConversation={onOpenConversation}
      onLeft={onLeft}
      pendingPrompt={workId ? undefined : pendingPrompt}
      onPromptConsumed={onPromptConsumed}
    />
  )

  return (
    <>
      <header className="project-home-bar">
        <IconButton
          label={t('Back')}
          icon={<ArrowLeft aria-hidden className="rtl:rotate-180" />}
          onClick={onBack}
        />
        {!workId && bot && (
          <ChatIcon
            size={28}
            title={bot.name}
            faces={[
              {
                id: bot.sessionId,
                name: bot.name,
                agent: {
                  ...(bot.avatar && { avatar: bot.avatar }),
                  ...(bot.avatarBackground && { avatarBackground: bot.avatarBackground }),
                },
              },
            ]}
          />
        )}
        <div className="project-home-title">
          <h1>{workId ? work?.title || t('Task') : (bot?.name ?? project.name)}</h1>
          <p>
            <ProjectIcon project={project} className="size-3" />
            {workId
              ? t('Task of {project}', { project: project.name })
              : t('Bot of the project {project}', { project: project.name })}
          </p>
        </div>
        <Button size="sm" variant="ghost" className="project-home-narrow" onClick={onPanel}>
          <PanelRight aria-hidden className="size-3.5" />
          {t('Tasks')}
        </Button>
      </header>
      {project.repos.length > 0 && !withRepos && !workId && (
        <div className="project-home-notice" role="status">
          <span>{t('Every linked repository is turned off for Agents.')}</span>
          <Button size="xs" variant="ghost" onClick={() => openProjectPage(teamId, project.id)}>
            {t('Project settings')}
          </Button>
        </div>
      )}
      <div className="project-home-chats">
        <div className="project-home-one" data-covered={Boolean(workId)} inert={Boolean(workId)}>
          {bot ? (
            chat(bot.sessionId, () => {})
          ) : (
            <BotPending error={error} retry={retry} host={host} />
          )}
        </div>
        {workId && (
          <div className="project-home-one">
            {project.visibility === 'private' && (
              <ProjectRuleReceipt
                key={`rules:${workId}`}
                teamId={teamId}
                projectId={project.id}
                sessionId={workId}
              />
            )}
            {chat(workId, onBack)}
          </div>
        )}
      </div>
    </>
  )
}

function BotPending({
  error,
  retry,
  host,
}: {
  error: unknown
  retry: () => void
  host: ProjectChatHost
}) {
  if (!error)
    return (
      <p className="project-home-empty" role="status">
        {t('Loading…')}
      </p>
    )
  const needsAi = error instanceof ProjectError && error.code === 'project_bot_runtime_required'

  return (
    <div className="project-home-empty" role="alert">
      <p>
        {needsAi
          ? t('This project’s Bot needs an AI. Connect one to this team and open it again.')
          : t('Could not open this project’s Bot.')}
      </p>
      <div className="flex justify-center gap-2">
        {needsAi && host.onOpenSettingsSection && (
          <Button size="sm" onClick={() => host.onOpenSettingsSection?.('workspace.computers')}>
            {t('Open settings')}
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={retry}>
          {t('Try again')}
        </Button>
      </div>
    </div>
  )
}
