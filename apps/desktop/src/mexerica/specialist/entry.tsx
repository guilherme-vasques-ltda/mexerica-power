import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'

import { SpecialistSuggestion } from './SpecialistSuggestion'

import type { ConversationProps } from '../../components/agent/panel/conversationProps'
import type { Tab } from '../../components/agent/panel/model'

export function specialistEntry({
  tab,
  teamId,
  visible,
  onOpenNuphosLink,
  currentUserId,
}: Pick<ConversationProps, 'teamId' | 'visible' | 'onOpenNuphosLink'> & {
  tab: Tab
  currentUserId?: string
}) {
  if (
    !visible ||
    !teamId ||
    !currentUserId ||
    !onOpenNuphosLink ||
    tab.foreign ||
    tab.readOnly ||
    tab.unsaved ||
    tab.slackThread
  )
    return null
  const revision = tab.messages.findLast((message) => message.role === 'user')?.id ?? ''

  return (
    <SpecialistSuggestion
      key={`specialist:${tab.sessionId}:${revision}`}
      teamId={teamId}
      userId={currentUserId}
      sessionId={tab.sessionId}
      revision={revision}
      onOpen={(agentSessionId) =>
        onOpenNuphosLink(
          pageLocationForNavigation(
            emptyNavigation({ kind: 'team', teamId }, 'team.agent', { agentSessionId }),
          ).href,
        )
      }
    />
  )
}
