// Who is in a project: its own Agent, the Agents linked to it, and the people who see it. Only a private
// project opens here, so the only person is who made it.
import { AgentAvatar } from '../../../components/agent/AgentAvatar'
import { Avatar } from '../../../components/Avatar'
import { useAgentSessions } from '../../../components/sidebar/agentSessions'
import { Button } from '../../../components/ui/button'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { isBotRow } from '../../../lib/agentAvatarChoices'
import { mexeriquinhaArt } from '../../mexeriquinhas'
import { ProjectAgentRows } from '../../project-agents/ProjectAgentRows'
import { useProjectAgents } from '../../project-agents/queries'
import { conversationProjectId } from '../../projects/sidebar'

import type { ProjectBot } from '../../../../shared/mexerica/project-home'
import type { ServerProject } from '../../projects/contract'

export function MembersPanel({
  teamId,
  project,
  bot,
  onOpenConversation,
  onChangeWhoSees,
}: {
  teamId: string
  project: ServerProject
  bot: ProjectBot | undefined
  onOpenConversation: (sessionId: string) => void
  onChangeWhoSees: () => void
}) {
  const user = useCurrentUser()
  const { enabled: cited } = useProjectAgents(teamId, project.id)
  const linked = (useAgentSessions(teamId).data ?? []).filter(
    (chat) =>
      isBotRow(chat) &&
      conversationProjectId(chat) === project.id &&
      chat.sessionId !== bot?.sessionId,
  )

  return (
    <div className="project-home-stack">
      <section>
        <h3>{t('Agents')}</h3>
        {cited && (
          <p className="project-home-note">
            {t(
              'One message, one answer. Those you cite with @ answer. Without a citation, the project’s Agent answers.',
            )}
          </p>
        )}
        <ul className="project-home-rows">
          {bot && (
            <li>
              <div>
                <AgentAvatar
                  agentId={bot.sessionId}
                  avatar={mexeriquinhaArt(bot.sessionId, bot.avatar)}
                  avatarBackground={bot.avatarBackground}
                  size={32}
                />
                <span>
                  <strong>{bot.name}</strong>
                  <small>
                    {cited
                      ? t('Answers when nobody is cited')
                      : t('Answers every message in this project’s conversation.')}
                  </small>
                </span>
              </div>
            </li>
          )}
          {!cited && (
            <>
              {linked.map((chat) => (
                <li key={chat.sessionId}>
                  <button type="button" onClick={() => onOpenConversation(chat.sessionId)}>
                    <AgentAvatar
                      agentId={chat.sessionId}
                      avatar={mexeriquinhaArt(chat.sessionId, chat.avatar)}
                      size={32}
                    />
                    <span>
                      <strong>{chat.title}</strong>
                      <small>{t('Works on this project in its own conversation.')}</small>
                    </span>
                  </button>
                </li>
              ))}
            </>
          )}
        </ul>
        {cited && (
          <ProjectAgentRows
            teamId={teamId}
            projectId={project.id}
            onOpenConversation={onOpenConversation}
          />
        )}
      </section>
      <section>
        <h3>{t('People')}</h3>
        <p className="project-home-note">{t('Only you see the project.')}</p>
        {user && (
          <ul className="project-home-rows">
            <li>
              <div>
                <Avatar src={user.avatarURL} name={user.name} size={32} className="rounded-full" />
                <span>
                  <strong>
                    {user.name} {t('(you)')}
                  </strong>
                  <small>{t('Created the project')}</small>
                </span>
              </div>
            </li>
          </ul>
        )}
        <div>
          <Button size="sm" variant="secondary" onClick={onChangeWhoSees}>
            {t('Change who sees it')}
          </Button>
        </div>
      </section>
    </div>
  )
}
