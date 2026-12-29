import { ChatDecisions } from '../projects/ChatDecisions'

import { followUpOffer } from './follow-up-intent'
import { FollowUps } from './FollowUps'

import type { Tab } from '../../components/agent/panel/model'
import type { MailScope } from './client'

export function ChatFollowUps({ scope, tab }: { scope: MailScope; tab: Tab }) {
  if (tab.slackThread || tab.botTopicOf) return null

  return (
    <>
      <FollowUps
        key={JSON.stringify([scope.teamId, scope.userId, tab.sessionId])}
        scope={scope}
        compact
        sessionId={tab.sessionId}
        offer={tab.streaming ? undefined : followUpOffer(tab.messages.at(-1))}
      />
      <ChatDecisions
        key={`${scope.teamId}:${scope.userId}:${tab.sessionId}`}
        {...scope}
        tab={tab}
      />
    </>
  )
}
