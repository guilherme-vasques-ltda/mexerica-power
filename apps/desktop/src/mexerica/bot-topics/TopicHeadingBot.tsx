// The Bot a topic belongs to, in the topic's header (MEP-1539): the strip's first tab says only
// "Main", so the Bot's name and face are kept here.
import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { t } from '../../i18n'

export function TopicHeadingBot({ teamId, bot }: { teamId: string; bot: string }) {
  const row = useAgentSessions(teamId).data?.find((session) => session.sessionId === bot)
  const name = row?.title?.trim() || t('Bot')

  return (
    <>
      <AgentAvatar
        agentId={bot}
        avatar={row?.avatar}
        avatarBackground={row?.avatarBackground}
        size={18}
        showBadge={false}
      />
      <span className="max-w-[200px] shrink-0 truncate text-primary">{name}</span>
      <span aria-hidden="true" className="shrink-0 text-tertiary">
        ·
      </span>
    </>
  )
}
