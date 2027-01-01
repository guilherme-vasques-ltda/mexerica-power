// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

import type { AgentConversationParticipant } from '../../api/agent-types'

type Person = Pick<AgentConversationParticipant, 'id' | 'name' | 'email' | 'isOwner' | 'agent'>

/** Match the server's handOverChannel order. The first remaining person takes over, never a Bot. */
export function leavingGroup(people: Person[], viewerId: string) {
  if (!people.some((p) => p.id === viewerId && p.isOwner))
    return t('You will leave this group and its chat will disappear from your list.')
  const successor = people.find((p) => !p.isOwner && !p.agent)

  return successor
    ? t('{name} will own this group and its message history.', {
        name: successor.name || successor.email,
      })
    : t('You are the last person in this group. Leaving will archive the chat.')
}
