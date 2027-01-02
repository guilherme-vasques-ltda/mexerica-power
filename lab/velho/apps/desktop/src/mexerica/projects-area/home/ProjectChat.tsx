// The chat of a project's own Bot, kept as it was under the chat of the Trabalho opened over it.
import { ArrowLeft, ListTree } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'
import { ChatSlotsContext } from '../../chat/chatSlotsContext'
import { ChatSpeakerContext } from '../../chat/useSpeakerBox'
import { ProjectCastProvider } from '../../project-agents/ProjectCastProvider'
import { useProjectAgents } from '../../project-agents/queries'
import { FoundLines, FoundQuestion } from '../../projects/found/FoundFolders'
import { useFoundFolders } from '../../projects/found/useFoundFolders'
import { ProjectGomo } from '../../projects/sidebar-section/ProjectGomo'
import { visibilityLabel } from '../../projects/sidebar-section/works'
import { rowsOf } from '../../work-tree/tree'
import { useWorkTreeActions } from '../../work-tree/useWorkTreeActions'

import { BotPending } from './BotPending'
import { Chat } from './Chat'
import { ProjectRuleReceipt } from './RequestRules'
import { StartedWorkContext } from './startedWorkContext'
import { WorkButtons, WorkState, WorkTitle } from './WorkHeader'

import type { ProjectBot } from '../../../../shared/mexerica/project-home'
import type { AgentPromptSeed } from '../../../components/agent/panel/model'
import type { ChatSpeaker } from '../../chat/speaker'
import type { ServerProject } from '../../projects/contract'
import type { WorkRow } from '../../work-tree/tree'
import type { AreaTask } from '../model'
import type { ProjectChatHost } from './Chat'
import type { ProjectWork } from './projectWork'
import type { Ref } from 'react'

const NOTHING_FOLDED = new Set<string>()

/** The rows from the root down to what this one came from. */
function rowsAbove(rows: WorkRow[], row: WorkRow | undefined): WorkRow[] {
  const parent = row?.parentId
    ? rows.find(({ conversation }) => conversation.sessionId === row.parentId)
    : undefined

  return parent ? [...rowsAbove(rows, parent), parent] : []
}

export function ProjectChat({
  teamId,
  project,
  tasks,
  nodes,
  host,
  bot,
  error,
  retry,
  workId,
  panelOpen,
  panelRef,
  onProject,
  onLeave,
  onOpenWork,
  onShowWork,
  onPanel,
  onSettings,
  onOpenConversation,
  pendingPrompt,
  onPromptConsumed,
}: {
  teamId: string
  project: ServerProject
  tasks: AreaTask[]
  nodes: ProjectWork[]
  host: ProjectChatHost
  bot: ProjectBot | undefined
  error: unknown
  retry: () => void
  workId: string | undefined
  panelOpen: boolean
  panelRef: Ref<HTMLButtonElement>
  /** To the chat of the project's own Bot. */
  onProject: () => void
  /** One step back in a narrow window, where the chat is a screen. */
  onLeave: () => void
  onOpenWork: (id: string) => void
  /** Finds a Trabalho in the tree, while the tree is in sight. */
  onShowWork?: (id: string) => void
  onPanel: () => void
  onSettings: () => void
  onOpenConversation: (sessionId: string) => void
  pendingPrompt?: AgentPromptSeed | null
  onPromptConsumed?: () => void
}) {
  const task = workId ? tasks.find((item) => item.sessionId === workId) : undefined
  const rows = rowsOf(nodes, () => true, NOTHING_FOLDED)
  const row = workId ? rows.find((item) => item.conversation.sessionId === workId) : undefined
  const doer = row?.face?.name
    ? { ...row.face, name: row.face.name, provider: row.conversation.agentRuntime }
    : null
  const actions = useWorkTreeActions({ teamId, nodes, onOpen: onOpenWork, onActed: () => {} })
  const found = useFoundFolders(teamId, project)
  const waiting = nodes.filter(({ state }) => state === 'waiting').length
  const { agents } = useProjectAgents(teamId, project.id)
  const members = agents.map((agent) => agent.name).join(', ')
  const allOff = project.repos.length > 0 && project.repos.every((r) => r.useWithBots === false)
  const chat = (sessionId: string, speaker: ChatSpeaker | null, onLeft: () => void) => (
    <ChatSpeakerContext key={sessionId} value={speaker}>
      <StartedWorkContext
        value={{ teamId, nodes, onOpen: onOpenWork, onShow: workId ? undefined : onShowWork }}
      >
        <Chat
          teamId={teamId}
          sessionId={sessionId}
          host={host}
          onOpenConversation={onOpenConversation}
          onLeft={onLeft}
          pendingPrompt={workId ? undefined : pendingPrompt}
          onPromptConsumed={onPromptConsumed}
        />
      </StartedWorkContext>
    </ChatSpeakerContext>
  )

  return (
    <>
      <header className="project-home-bar">
        <IconButton
          label={t('Back')}
          className="project-home-narrow"
          icon={<ArrowLeft aria-hidden className="rtl:rotate-180" />}
          onClick={onLeave}
        />
        {row && task ? (
          <>
            <WorkTitle
              projectName={project.name}
              above={rowsAbove(rows, row)}
              row={row}
              onProject={onProject}
              onOpen={onOpenWork}
            />
            <WorkState row={row} />
            <WorkButtons key={workId} teamId={teamId} task={task} row={row} actions={actions} />
          </>
        ) : (
          <>
            <ProjectGomo projectId={project.id} className="size-7" />
            <div className="project-home-title">
              <h1>{project.name}</h1>
              <p>
                {t('Bot of the project')}
                {members && `, ${members}`} · {visibilityLabel(project.visibility)}
              </p>
            </div>
          </>
        )}
        <Button
          ref={panelRef}
          size="sm"
          variant="secondary"
          className={panelOpen ? 'project-home-narrow' : undefined}
          onClick={onPanel}
        >
          <ListTree aria-hidden className="size-3.5" />
          {t('Tasks')}
          {waiting > 0 && (
            <span className="font-semibold text-status-attention">
              <span aria-hidden>{waiting}</span>
              <span className="sr-only">
                {waiting === 1
                  ? t('1 waiting for you|project')
                  : t('{n} waiting for you|project', { n: waiting })}
              </span>
            </span>
          )}
        </Button>
      </header>
      {row && actions.busy(row) && <div className="project-home-confirm">{actions.below(row)}</div>}
      {allOff && !workId && (
        <div className="project-home-notice" role="status">
          <span>{t('Every linked repository is turned off for Agents.')}</span>
          <Button size="xs" variant="ghost" onClick={onSettings}>
            {t('Project settings')}
          </Button>
        </div>
      )}
      <div className="project-home-chats">
        <div className="project-home-one" data-covered={Boolean(workId)} inert={Boolean(workId)}>
          {bot ? (
            <ChatSlotsContext
              value={{ line: <FoundLines {...found} />, question: <FoundQuestion {...found} /> }}
            >
              <ProjectCastProvider
                teamId={teamId}
                projectId={project.id}
                bot={bot}
                onOpenConversation={onOpenConversation}
              >
                {chat(bot.sessionId, { ...bot, id: bot.sessionId, to: project.name }, () => {})}
              </ProjectCastProvider>
            </ChatSlotsContext>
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
            {chat(workId, doer, onProject)}
          </div>
        )}
      </div>
    </>
  )
}
