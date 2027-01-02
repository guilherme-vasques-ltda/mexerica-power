// A shared project opens on its one conversation (MEP-2716), where people and Agents write.
import { ArrowLeft, ListTree, SlidersHorizontal } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'

import { PROJECT_SEAT } from '../../../shared/mexerica/project-talk'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { memberDisplayName, useTeamMembers } from '../../lib/bindingAccess'
import { CitedStatus } from '../project-agents/CitedStatus'
import { ProjectGomo } from '../projects/sidebar-section/ProjectGomo'
import { visibilityLabel } from '../projects/sidebar-section/works'

import { projectSeat, useTalkAgents } from './agents'
import { latestRuns } from './notices'
import { useTalk } from './queries'
import { TalkComposer } from './TalkComposer'
import { TalkLog } from './TalkLog'
import { ProjectWrites } from './writes/ProjectWrites'
import '../projects-area/home/project-home.css'
import './project-talk.css'

import type { Talk, TalkMessage } from '../../../shared/mexerica/project-talk'
import type { ServerProject } from '../projects/contract'

/** How close to the end still counts as reading the end. */
const AT_END = 80

/** The end of the conversation stays in sight, unless the person scrolled up to read. */
function useAtEnd(count: number) {
  const log = useRef<HTMLDivElement>(null)
  const follow = useRef(true)

  useLayoutEffect(() => {
    const box = log.current

    if (box && follow.current) box.scrollTop = box.scrollHeight
  }, [count])
  // The cards of an Agent's changes arrive after the answer: they are followed as they appear.
  useLayoutEffect(() => {
    const box = log.current
    const column = box?.firstElementChild

    if (!box || !column || typeof ResizeObserver === 'undefined') return
    const grown = new ResizeObserver(() => {
      if (follow.current) box.scrollTop = box.scrollHeight
    })

    grown.observe(column)

    return () => grown.disconnect()
  }, [])

  return {
    ref: log,
    onScroll: () => {
      const box = log.current!

      follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < AT_END
    },
  }
}

export function ProjectTalk({
  teamId,
  project,
  onBack,
  onTasks,
  onSettings,
  onChooseAi,
}: {
  teamId: string
  project: ServerProject
  onBack: () => void
  onTasks: () => void
  onSettings: () => void
  onChooseAi: () => void
}) {
  const userId = useCurrentUser()?.id ?? ''
  const { talk, failed, retry, send } = useTalk(teamId, project.id)
  const members = useTeamMembers(teamId)
  const own = projectSeat()
  const agents = useTalkAgents(teamId)
  const wholeTeam = project.visibility === 'team'
  const viewers = wholeTeam
    ? members.length
    : new Set([project.createdBy, ...project.memberIds]).size
  const others = Math.max(0, viewers - 1)
  const answered = [
    ...new Set(
      (talk?.messages ?? []).flatMap((message) =>
        message.agentId && message.agentId !== PROJECT_SEAT && message.agentName
          ? [message.agentName]
          : [],
      ),
    ),
  ]
  const who = new Intl.ListFormat(document.documentElement.lang || undefined, {
    type: 'conjunction',
  }).format([
    own.name,
    ...answered,
    ...(others ? [others === 1 ? t('1 person') : t('{n} people', { n: others })] : []),
  ])
  // Only a project with repositories for its Agents has code to read or change.
  const hasCode = project.repos?.some((repo) => repo.useWithBots !== false) ?? false
  const { ref, onScroll } = useAtEnd((talk?.messages.length ?? 0) + (talk?.runs.length ?? 0))
  const askAgain = (message: TalkMessage, agentIds: string[]) => {
    send({ messageId: message.id, text: message.text, agentIds }).catch(() =>
      toast.error(t('Could not call the Agent. Try again.')),
    )
  }

  return (
    <section className="project-talk" aria-label={project.name}>
      <header className="project-home-bar">
        <IconButton label={t('Back')} icon={<ArrowLeft aria-hidden />} onClick={onBack} />
        <ProjectGomo projectId={project.id} className="size-7" />
        <div className="project-home-title">
          <h1>{project.name}</h1>
          <p>
            {who} · {visibilityLabel(project.visibility)}
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={onTasks}>
          <ListTree aria-hidden className="size-3.5" />
          {t('Tasks')}
        </Button>
        <IconButton
          label={t('Project settings')}
          icon={<SlidersHorizontal aria-hidden />}
          onClick={onSettings}
        />
      </header>
      <div ref={ref} onScroll={onScroll} className="project-talk-log" aria-live="polite">
        <div className="project-talk-column">
          {!talk && !failed && (
            <p role="status" className="text-secondary">
              {t('Loading…')}
            </p>
          )}
          {!talk && failed && (
            <div className="project-talk-empty">
              <p>{t('Could not load the conversation.')}</p>
              <Button size="sm" variant="secondary" onClick={retry}>
                {t('Try again')}
              </Button>
            </div>
          )}
          {talk?.messages.length === 0 && (
            <div className="project-talk-empty">
              <ProjectGomo projectId={project.id} className="size-16" />
              <h2>{t('What do you want to do first?')}</h2>
              <p>{t('The project’s Agent answers. To talk to another, cite its name with @.')}</p>
            </div>
          )}
          {talk && (
            <TalkLog
              talk={talk}
              userId={userId}
              avatars={new Map(members.map((member) => [member.id, member.avatarURL]))}
              names={[
                own.name,
                ...agents.map((agent) => agent.name),
                ...answered,
                ...members.map(memberDisplayName),
              ]}
              agents={agents}
              onAskAgain={askAgain}
              onChooseAi={onChooseAi}
              onViewInstructions={onSettings}
            />
          )}
          {talk && hasCode && (
            <ProjectWrites
              teamId={teamId}
              projectId={project.id}
              projectName={project.name}
              talk={talk}
              userId={userId}
            />
          )}
        </div>
      </div>
      {talk && (
        <div className="project-talk-foot">
          <CitedStatus cast={statusOf(talk, [own, ...agents])} />
          <TalkComposer
            projectName={project.name}
            own={own}
            agents={agents}
            cited={talk.cited}
            wholeTeam={wholeTeam}
            codeProject={hasCode ? project.id : undefined}
            send={send}
          />
        </div>
      )}
    </section>
  )
}

/** The person's runs still answering or failed, in the words of the private conversation. */
function statusOf(talk: Talk, agents: { id: string; name: string }[]) {
  return {
    own: { sessionId: PROJECT_SEAT, name: '', added: false },
    agents: agents.map(({ id, name }) => ({ sessionId: id, name, added: false })),
    answers: latestRuns(talk.runs).flatMap(({ messageId, agentId, state }) =>
      state === 'running' || state === 'failed'
        ? [{ messageId, agentId, sessionId: '', state }]
        : [],
    ),
    cite: async () => {},
    open: () => {},
  }
}
