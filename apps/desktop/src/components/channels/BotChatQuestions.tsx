// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMemo } from 'react'

import { api } from '../../api'
import { useStableCallback } from '../../hooks/useStableCallback'
import { AnswerFailure } from '../../views/inbox/AnswerFailure'
import { dismissQuestion, explainQuestion, snoozeQuestion } from '../../views/inbox/dismissQuestion'
import { DismissQuestionButton } from '../../views/inbox/DismissQuestionButton'
import { QuestionSource } from '../../views/inbox/QuestionRail'
import { unsentPlace } from '../../views/inbox/unsentAnswers'
import { answerQuestion, useAnswerFailure } from '../../views/inbox/useInbox'
import { DecisionToolPart } from '../agent/panel/ConnectCard'
import { CardConversationContext, ConnectCardContext } from '../agent/panel/connectCardContext'
import { parseChoiceRequest } from '../agent/panel/connectCardModel'

import { botChatQuestion } from './botChatQuestion'

import type { DecisionAnswer } from '../../api/agent-chat-types'
import type { ConnectCardContextValue } from '../agent/panel/connectCardContext'
import type { CredentialSelectorControl } from '../agent/panel/credentialSections'
import type { SessionInputRequest } from '../agent/summary/sessionInputRequests'
import type { ReactNode } from 'react'

/** One open question in a Bot's chat, answerable where the card itself can send the answer. */
export function BotChatQuestion({
  request,
  teamId,
  credentials,
  onOpenSession,
  dismissible,
  onAnswer,
  onSendFailed,
  fullBody,
  source: namedSource,
  answerKey,
}: {
  request: Pick<
    SessionInputRequest,
    'sessionId' | 'title' | 'avatar' | 'agentRuntime' | 'inputRequest'
  >
  teamId: string
  /** The asking conversation's credential picker, for its Connect card; absent where it cannot be changed here. */
  credentials?: CredentialSelectorControl
  /** Absent for the Bot's own questions, which name no source. */
  onOpenSession?: (sessionId: string) => void
  /** It can be withdrawn unanswered from here. */
  dismissible?: boolean
  /** Answers the question: the server wakes the agent that asked. */
  onAnswer: (answer: DecisionAnswer, requestId: string) => void
  /** Hears why a secure card's reply did not go through, for a list the viewer has moved on in. */
  onSendFailed?: (reason: string) => void
  /** Shows the question's body in full, as the Inbox does. */
  fullBody?: boolean
  /** Mexerica: names where it was asked in place of a conversation opened from here. */
  source?: ReactNode
  /** Mexerica: where an answer sent from here is held, for a question whose id is not unique on its own. */
  answerKey?: string
}) {
  const hasCredentials = credentials !== undefined
  const { part, questions, answerable, replyTo } = useMemo(
    () => botChatQuestion(request.inputRequest, hasCredentials),
    [request.inputRequest, hasCredentials],
  )
  const failure = useAnswerFailure(answerKey ?? request.inputRequest.id)
  const conversation = useMemo(
    () => ({ teamId, sessionId: request.sessionId, name: request.title }),
    [teamId, request.sessionId, request.title],
  )
  const stableOnAnswer = useStableCallback(onAnswer)
  const stableOnSendFailed = useStableCallback((reason: string) => onSendFailed?.(reason))
  const hasOpenSession = onOpenSession !== undefined
  const handleOpenSession = useStableCallback(() => onOpenSession?.(request.sessionId))
  // A question card names who asked and is dismissed inside itself; the other cards keep both outside.
  const choice = parseChoiceRequest(part.input) !== null && !request.inputRequest.desktop
  // A secure card is dismissed inside itself too, but names no source. One it cannot answer has no Dismiss.
  const dismissedInside = (choice && answerable) || Boolean(request.inputRequest.secretName)
  const askedIn = useMemo(
    () =>
      hasOpenSession ? (
        <QuestionSource
          conversation={request}
          askedAt={request.inputRequest.askedAt}
          updatedAt={request.inputRequest.updatedAt}
          onOpen={handleOpenSession}
        />
      ) : undefined,
    [hasOpenSession, request, handleOpenSession],
  )
  const source = namedSource ?? askedIn
  const requestId = request.inputRequest.id
  const sessionId = request.sessionId
  const connectCardValue = useMemo<ConnectCardContextValue>(() => {
    const dismiss = dismissible
      ? (_card: unknown, reason?: string) => dismissQuestion(teamId, sessionId, requestId, reason)
      : undefined
    const snooze = dismissible
      ? (_card: unknown, until: Date) => void snoozeQuestion(teamId, sessionId, requestId, until)
      : undefined
    const unsnooze = dismissible
      ? () => void snoozeQuestion(teamId, sessionId, requestId, null)
      : undefined

    return {
      credentials,
      // Only a secure card sends: the line naming where its value was saved.
      send: (text, card) =>
        void answerQuestion(teamId, sessionId, replyTo(card), text).then(
          (failed) => failed && stableOnSendFailed(failed),
        ),
      answer: (answer, card) => stableOnAnswer(answer, replyTo(card)),
      unsent: () => unsentPlace(teamId, sessionId, questions[0], answerKey),
      dismiss,
      snooze,
      unsnooze,
      explain: () => explainQuestion(teamId, sessionId, requestId),
      source,
      // Written on the asking agent's runtime, as its own secure card writes it.
      saveSecret: async (name, value) =>
        (await api.agentSaveSecret(sessionId, name, value, teamId)).path,
      openQuestions: questions,
      fullBody,
    }
  }, [
    answerKey,
    credentials,
    dismissible,
    fullBody,
    questions,
    replyTo,
    requestId,
    sessionId,
    source,
    stableOnAnswer,
    stableOnSendFailed,
    teamId,
  ])

  return (
    <div className="flex flex-col gap-1.5">
      {!choice && source}
      <ConnectCardContext.Provider value={connectCardValue}>
        <CardConversationContext.Provider value={conversation}>
          <DecisionToolPart part={part} now={0} teamId={teamId} canReply={answerable} />
        </CardConversationContext.Provider>
      </ConnectCardContext.Provider>
      {failure && <AnswerFailure message={failure} />}
      {!dismissedInside && dismissible && (
        <DismissQuestionButton
          teamId={teamId}
          sessionId={request.sessionId}
          requestId={request.inputRequest.id}
        />
      )}
    </div>
  )
}
