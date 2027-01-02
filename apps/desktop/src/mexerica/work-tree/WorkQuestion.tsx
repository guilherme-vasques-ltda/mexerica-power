import clsx from 'clsx'
import { useEffect, useRef } from 'react'

import { AskedQuestion } from '../../components/channels/AskedQuestion'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { answerDecision } from '../../views/inbox/useInbox'
import { atRevision } from '../decision-revision'
import { questionGoneText } from '../notification-target/texts'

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
  bare,
}: {
  teamId: string
  conversation: AgentConversation
  inputRequest: AgentInputRequest
  /** Opened from a row, which it closes back to; without it the question stays where it is. */
  onClose?: () => void
  /** A quick question without its card, for a narrow column. */
  bare?: boolean
}) {
  const opened = Boolean(onClose)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (opened) box.current?.focus()
  }, [opened])
  const answer = async (given: DecisionAnswer, requestId = inputRequest.id) => {
    onClose?.()
    let gone = false
    const taken = await answerDecision(
      teamId,
      conversation.sessionId,
      requestId,
      atRevision(given, inputRequest),
      (code) => {
        gone = code === 'decision_already_answered'
      },
    )

    if (taken) toast.success(t('Answer sent'))
    else if (gone) toast.info(questionGoneText())
    else toast.error(t('Could not send your answer. Try again.'))
  }

  return (
    <div
      ref={box}
      role="group"
      tabIndex={-1}
      aria-label={inputRequest.question}
      className={clsx('mb-2 flex flex-col items-start gap-1 outline-none', onClose && 'ms-5 me-1')}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose?.()
      }}
    >
      <div className="w-full min-w-0">
        {isQuickQuestion(inputRequest) ? (
          <QuickAnswer
            request={inputRequest}
            bare={bare}
            onAnswer={(given) => void answer(given)}
          />
        ) : (
          <AskedQuestion
            request={{ ...conversation, inputRequest }}
            teamId={teamId}
            dismissible
            onAnswer={(given, requestId) => void answer(given, requestId)}
          />
        )}
      </div>
      {onClose && (
        <Button size="sm" variant="ghost" onClick={onClose}>
          {t('Close')}
        </Button>
      )}
    </div>
  )
}
