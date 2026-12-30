import type { AgentConversation, AgentConversationDetail } from '../../api'

/**
 * What an open channel shows, as a probe reports it: a change refetches it.
 * Its name and faces belong here too: a Bot chat is named after the Bot, so
 * renaming the Bot changes them without a new post. Access can also change without a post.
 */
export function channelRevision(
  probe: Pick<
    AgentConversation,
    | 'transcriptUpdatedAt'
    | 'messageCount'
    | 'agentSessionIds'
    | 'title'
    | 'faces'
    | 'groupPhoto'
    | 'archivedAt'
    | 'readOnly'
    | 'isOwner'
    | 'generalAccess'
    | 'group'
    | 'external'
    | 'externalBotDirect'
    | 'externalBotPrivateRoom'
    | 'activitySource'
    | 'owner'
  > &
    Pick<AgentConversationDetail, 'timelineEvents' | 'slackThread'>,
): string {
  return JSON.stringify([
    probe.transcriptUpdatedAt ?? '',
    probe.messageCount,
    probe.agentSessionIds ?? [],
    probe.title,
    probe.faces ?? [],
    probe.groupPhoto ?? null,
    probe.timelineEvents ?? [],
    probe.archivedAt,
    probe.readOnly,
    probe.isOwner,
    probe.owner?.id,
    probe.generalAccess,
    probe.group,
    probe.external,
    probe.externalBotDirect,
    probe.externalBotPrivateRoom,
    probe.activitySource?.linkedSlackThread,
    probe.slackThread,
  ])
}
