import { useEffect, useRef } from 'react'

import { AskedQuestion } from '../../components/channels/AskedQuestion'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { answerDecision } from '../../views/inbox/useInbox'
import { atRevision } from '../decision-revision'

import { QuickAnswer } from './QuickAnswer'
import { isQuickQuestion } from './quickQuestion'

import type { DecisionAnswer } from '../../api/agent-chat-types'
import type { AgentConversation, AgentInputRequest } from '../../api/agent-types'

/** The question a row waits on, answered where the row is, as in the Inbox. */
export default function WorkQuestion({
  teamId,
  conversation,
  inputRequest,
  onClose,
}: {
  teamId: string
  conversation: AgentConversation
  inputRequest: AgentInputRequest
  onClose: () => void
}) {
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => box.current?.focus(), [])
  const answer = async (given: DecisionAnswer, requestId = inputRequest.id) => {
    onClose()
    const taken = await answerDecision(
      teamId,
      conversation.sessionId,
      requestId,
      atRevision(given, inputRequest),
    )

    if (taken) toast.success(t('Answer sent'))
    else toast.error(t('Could not send your answer. Try again.'))
  }

  return (
    <div
      ref={box}
      role="group"
      tabIndex={-1}
      aria-label={inputRequest.question}
      className="mb-2 ms-5 me-1 flex flex-col items-start gap-1 outline-none"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
    >
      <div className="w-full min-w-0">
        {isQuickQuestion(inputRequest) ? (
          <QuickAnswer request={inputRequest} onAnswer={(given) => void answer(given)} />
        ) : (
          <AskedQuestion
            request={{ ...conversation, inputRequest }}
            teamId={teamId}
            dismissible
            onAnswer={(given, requestId) => void answer(given, requestId)}
          />
        )}
      </div>
      <Button size="sm" variant="ghost" onClick={onClose}>
        {t('Close')}
      </Button>
    </div>
  )
}
