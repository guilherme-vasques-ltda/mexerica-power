// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { X } from 'lucide-react'
import { useState } from 'react'

import { MessageResponse } from '../../components/agent/MessageResponse'
import { parseChoiceRequest } from '../../components/agent/panel/choiceRequest'
import { answeredBySelection } from '../../components/agent/panel/connectCardModel'
import { CardConversationContext } from '../../components/agent/panel/connectCardContext'
import { CredentialSelectorButton } from '../../components/agent/panel/CredentialSelectorButton'
import {
  clickOptions,
  formQuestions,
  ownBody,
} from '../../components/agent/panel/decisionFormModel'
import { DecisionOptions, PILL } from '../../components/agent/panel/DecisionOptions'
import { DecisionTitle } from '../../components/agent/panel/DecisionTitle'
import { DismissReason } from '../../components/agent/panel/DismissReason'
import { botChatQuestion } from '../../components/channels/botChatQuestion'
import { BotChatQuestion } from '../../components/channels/BotChatQuestions'
import { PushedFiles } from '../../components/channels/ChannelFiles'
import { useBotCredentials } from '../../components/channels/useBotCredentials'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { maySuggestAnswer } from '../../mexerica/berga/answer-suggestion'
import { SuggestedAnswer } from '../../mexerica/berga/SuggestedAnswer'
import { unconfirmedText } from '../../mexerica/confirmed-send/confirmedSend'
import { Pocket } from '../../mexerica/pocket/Pocket'
import { QuestionExplain } from '../../mexerica/question-explain/QuestionExplain'

import { AnswerFailure } from './AnswerFailure'
import { explainQuestion } from './dismissQuestion'
import { KeyHint } from './KeyHint'
import { InboxAuthor } from './InboxAuthor'
import { SnoozeMenu } from './SnoozeMenu'
import { unsentPlace } from './unsentAnswers'
import { useDigitKeys } from './useDigitKeys'
import { useAnswerFailure } from './useInbox'

import type { DecisionAnswer } from '../../api/agent-chat-types'
import type { AgentConversation, AgentInputRequest } from '../../api/agent-types'

/**
 * The Inbox's open question, read as a page: who asked and when, the question
 * as its headline and what the agent wrote to decide it from. A choice, of one
 * answer or several, is the card's own row of options, "Other…" to answer in
 * words, Snooze and Dismiss, all the same pill; the answer wakes the agent that
 * asked, and no message is sent. A secret, an integration or a computer keeps
 * the card the conversation draws: a secret sends only where
 * its value was saved, and an integration is selected in the asking
 * conversation's credentials, by whoever may change them, and a computer card
 * shows its desktop live, to take over. Snooze sets it aside
 * until a time; Dismiss closes it, with a reason for the agent if one is given.
 */
export function DecisionCard({
  teamId,
  conversation,
  bot,
  request,
  keys,
  onAnswer,
  onSnooze,
  onDismiss,
  onOpenSource,
}: {
  teamId: string
  conversation: AgentConversation
  /** The Bot it works under, when a Bot's task asked: the Inbox lists it there. */
  bot: AgentConversation | undefined
  request: AgentInputRequest
  /** Its keys are live: 1–9 choose, Esc closes "Other…". */
  keys: boolean
  onAnswer: (answer: DecisionAnswer) => void
  onSnooze: (until: Date) => void
  onDismiss: (reason: string) => void
  onOpenSource: (source: AgentConversation) => void
}) {
  const { sessionId } = conversation
  const source = bot ?? conversation
  const canManage = Boolean(conversation.canManage) && !conversation.readOnly
  // Answered by selecting it in the asking conversation's credentials, with or without a Connect card.
  const connect = answeredBySelection(request)
  const credentials = useBotCredentials(teamId, connect && canManage ? sessionId : undefined)
  const { part, questions, typed } = botChatQuestion(request)
  const page = pageChoice(request, part.input, typed)
  const failure = useAnswerFailure(request.id)
  const [other, setOther] = useState(false)
  const [dismissing, setDismissing] = useState(false)
  // ↵ and esc act only in the field that has the caret.
  const [typing, setTyping] = useState(false)

  const digitKeysLive = keys && !other && !dismissing
  const taskSubject =
    bot && conversation.title?.trim() && conversation.title.trim() !== bot.title?.trim()
      ? conversation.title.trim()
      : undefined
  const digitKey = (index: number) => (index < 9 ? String(index + 1) : undefined)

  useDigitKeys(digitKeysLive, page?.keyOptions, onAnswer)

  const asides = !dismissing && (
    <Button
      variant="secondary"
      size="sm"
      className={PILL}
      onClick={() => {
        setOther(false)
        setDismissing(true)
      }}
    >
      <X aria-hidden className="size-3.5" />
      {t('Dismiss')}
    </Button>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <article
        data-inbox-card={request.id}
        tabIndex={-1}
        onFocus={(event) => setTyping(event.target instanceof HTMLInputElement)}
        onBlur={() => setTyping(false)}
        className="mx-auto flex w-full max-w-[790px] flex-col px-4 pb-10 pt-5 @lg:px-7 @lg:pt-9 outline-none"
      >
        <InboxAuthor
          conversation={source}
          askedAt={request.askedAt}
          updatedAt={request.updatedAt}
          onOpen={() => onOpenSource(source)}
        >
          <SnoozeMenu onSnooze={onSnooze} />
        </InboxAuthor>
        {page ? (
          <>
            <div className="mt-3">
              <DecisionTitle
                as="h1"
                source={taskSubject}
                className="text-[18px] font-semibold leading-7 text-main"
              >
                {request.question}
              </DecisionTitle>
            </div>
            {page.body && (
              <MessageResponse
                className="selectable mt-3 text-[15px] leading-relaxed text-primary"
                streaming={false}
                teamId={teamId}
              >
                {page.body}
              </MessageResponse>
            )}
            <QuestionExplain
              key={request.id}
              explain={request.explain}
              onAsk={() => explainQuestion(teamId, sessionId, request.id)}
              teamId={teamId}
            />
            {page.files && (
              <div className="mt-3 flex flex-col">
                <PushedFiles teamId={teamId} groupIds={page.files} />
              </div>
            )}
            {maySuggestAnswer(request, conversation) && (
              <SuggestedAnswer
                teamId={teamId}
                sessionId={sessionId}
                request={request}
                onAnswer={onAnswer}
              />
            )}
            <CardConversationContext.Provider value={{ teamId, sessionId }}>
              <Pocket className="mt-3">
                <DecisionOptions
                  key={request.id}
                  questions={page.questions}
                  disabled={false}
                  typeable={typed}
                  revision={request.revision}
                  files={
                    request.answerFiles && request.revision !== undefined
                      ? { teamId, sessionId, requestId: request.id, revision: request.revision }
                      : undefined
                  }
                  unsent={unsentPlace(teamId, sessionId, questions[0])}
                  keyTitle={digitKeysLive ? digitKey : undefined}
                  keyAria={digitKeysLive ? digitKey : undefined}
                  onSubmit={onAnswer}
                  onTyping={(open) => {
                    setOther(open)
                    if (open) setDismissing(false)
                  }}
                  closesWords={dismissing}
                  voiceTeamId={teamId}
                >
                  {asides}
                </DecisionOptions>
              </Pocket>
            </CardConversationContext.Provider>
            {failure && <AnswerFailure message={failure} />}
          </>
        ) : (
          <div className="mt-3 flex flex-col gap-3">
            <BotChatQuestion
              request={{ sessionId, title: conversation.title, inputRequest: request }}
              teamId={teamId}
              credentials={credentials}
              onAnswer={(answer) => onAnswer(answer)}
              onSendFailed={(reason) =>
                reason === unconfirmedText()
                  ? toast.error(reason)
                  : toast.error(t('Could not send your answer'), reason)
              }
              fullBody
            />
            {/* The conversation's own picker, as its composer has it: a personal
                credential, or one of several, is chosen here. */}
            {credentials && (
              <div>
                <CredentialSelectorButton {...credentials} hero={false} personalIdentity />
              </div>
            )}
            {/* Only its owner selects a conversation's credentials; anyone else answers there. */}
            {connect && !canManage && (
              <span className="text-[12px] text-tertiary">
                {t('Only the owner of this conversation can connect this.')}
              </span>
            )}
            <div className="flex flex-wrap items-center gap-2">{asides}</div>
          </div>
        )}
        {dismissing && (
          <div className="mt-4">
            <DismissReason onDismiss={onDismiss} onClose={() => setDismissing(false)} />
          </div>
        )}
        <footer className="mt-4 flex items-center gap-3 text-xs text-tertiary">
          {(other || dismissing) && typing ? (
            <>
              <KeyHint keys={['↵']} label={dismissing ? t('Dismiss') : t('Send')} />
              <KeyHint keys={['esc']} label={t('Close')} />
            </>
          ) : (
            <>
              <KeyHint keys={['↑', '↓']} label={t('Navigate')} />
              {page?.keyOptions && !other && !dismissing && (
                <KeyHint
                  keys={page.keyOptions.slice(0, 2).map((_, index) => String(index + 1))}
                  label={t('Choose')}
                />
              )}
            </>
          )}
        </footer>
      </article>
    </div>
  )
}

/**
 * A choice answered on the page, of one answer or several: its questions, the
 * body the agent wrote, and the options 1–9 choose when a click answers it.
 * Null for a secret, an integration or a computer, which keep their own card.
 */
function pageChoice(request: AgentInputRequest, input: unknown, typed: boolean) {
  const choice = parseChoiceRequest(input)

  if (!choice || answeredBySelection(input) || request.desktop || request.cloudKeys) return null
  const questions = formQuestions(choice)

  if (!typed && !questions.some((q) => q.options.length > 0)) return null
  const clicked = clickOptions(questions)

  return {
    questions,
    body: ownBody(choice.body, choice.questions),
    files: choice.files,
    keyOptions: clicked?.length ? clicked : undefined,
  }
}
