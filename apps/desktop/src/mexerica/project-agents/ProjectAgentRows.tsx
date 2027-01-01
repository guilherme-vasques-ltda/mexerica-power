// The other Agents of a project, in its Members (MEP-2961): open, take out, and add one.
import { Plus, X } from 'lucide-react'
import { useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { mexeriquinhaArt } from '../mexeriquinhas'

import { useAgentChanges, useProjectAgents } from './queries'

import type { ProjectAgent } from '../../../shared/mexerica/project-agents'

const Face = ({ agent }: { agent: ProjectAgent }) => (
  <AgentAvatar
    agentId={agent.sessionId}
    avatar={mexeriquinhaArt(agent.sessionId, agent.avatar)}
    avatarBackground={agent.avatarBackground}
    size={32}
  />
)

export function ProjectAgentRows({
  teamId,
  projectId,
  onOpenConversation,
}: {
  teamId: string
  projectId: string
  onOpenConversation: (sessionId: string) => void
}) {
  const { agents, addable } = useProjectAgents(teamId, projectId)
  const changes = useAgentChanges(teamId, projectId)
  const [adding, setAdding] = useState(false)
  const run = (change: Promise<void>) => {
    change.catch(() => toast.error(t('Could not change the project’s Agents. Try again.')))
  }

  return (
    <>
      {agents.length > 0 && (
        <ul className="project-home-rows">
          {agents.map((agent) => (
            <li key={agent.sessionId} className="flex items-center gap-2">
              <button
                type="button"
                className="min-w-0 flex-1"
                onClick={() => onOpenConversation(agent.sessionId)}
              >
                <Face agent={agent} />
                <span>
                  <strong>{agent.name}</strong>
                  <small>{t('Answers when you cite it')}</small>
                </span>
              </button>
              {agent.added && (
                // In a span: a row's own buttons take its whole width.
                <span className="shrink-0">
                  <IconButton
                    label={t('Remove {name} from the project', { name: agent.name })}
                    icon={<X aria-hidden />}
                    onClick={() => run(changes.remove(agent.sessionId))}
                  />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <>
          <p className="project-home-note">
            {t(
              'A cited Agent reads the latest messages of this conversation and sends them to the AI it uses, which may be from another company.',
            )}
          </p>
          <ul className="project-home-rows">
            {addable.map((agent) => (
              <li key={agent.sessionId}>
                <button
                  type="button"
                  onClick={() => {
                    setAdding(false)
                    run(changes.add(agent.sessionId))
                  }}
                >
                  <Face agent={agent} />
                  <span>
                    <strong>{agent.name}</strong>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <div>
        {adding ? (
          <Button size="sm" variant="secondary" onClick={() => setAdding(false)}>
            {t('Close')}
          </Button>
        ) : (
          addable.length > 0 && (
            <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
              <Plus aria-hidden className="size-3.5" />
              {t('Add Agent')}
            </Button>
          )
        )}
      </div>
    </>
  )
}
