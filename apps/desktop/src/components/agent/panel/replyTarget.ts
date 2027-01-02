// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { openInputRequests } from '../../../lib/agentInputRequests.ts'

import type { AgentConversation, AgentInputRequest } from '../../../api/agent-types'

/**
 * An open question a message can answer. A `secret` one (category `credential`)
 * is answered in its secure card, never by typing in the chat.
 */
export type ReplyQuestion = {
  id: string
  question: string
  /** The markdown the agent wrote to decide from. */
  body?: string
  options?: string[]
  multiSelect?: boolean
  questions?: AgentInputRequest['questions']
  files?: string[]
  answerFiles?: true
  optionDetails?: AgentInputRequest['optionDetails']
  secret?: true
  secretName?: string
  secretDestination?: AgentInputRequest['secretDestination']
  /** The details a secure card asks for together, and the site they are entered on. */
  fields?: AgentInputRequest['fields']
  site?: string
  /** The providers an `integration` request asks to connect. */
  providers?: string[]
  /** The member's own credential an `integration` request asks for. */
  credentials?: AgentInputRequest['credentials']
  /** The desktop a `computer` request hands over. */
  desktop?: AgentInputRequest['desktop']
  mexericaConnect?: AgentInputRequest['mexericaConnect']
  mexericaSettings?: AgentInputRequest['mexericaSettings']
  cloudKeys?: AgentInputRequest['cloudKeys']
  /** When its owner snoozed it out of their Inbox until. */
  snoozedUntil?: string
  explain?: AgentInputRequest['explain']
  revision?: number
  /** A plain `preference`: never an approval, a risk, a plan or a card that asks for more than an answer. */
  ordinary?: true
}

/** A question card as the transcript shows it. */
export type DecisionCardRef = {
  toolCallId: string
  /** The request id the tool result names, when it differs from the call id. */
  requestId?: string
  question?: string
  options?: string[]
  /** A secure input card's secret. */
  secretName?: string
}

/** One open request as a question; a `credential` one is a secret. */
export function requestQuestion({
  id,
  question,
  body,
  options,
  multiSelect,
  questions,
  files,
  answerFiles,
  optionDetails,
  category,
  secretName,
  secretDestination,
  fields,
  site,
  providers,
  credentials,
  desktop,
  mexericaConnect,
  mexericaSettings,
  cloudKeys,
  snoozedUntil,
  explain,
  revision,
  planId,
}: Pick<
  AgentInputRequest,
  'category' | 'planId' | (keyof ReplyQuestion & keyof AgentInputRequest)
>): ReplyQuestion {
  return {
    id,
    question,
    ...(body && { body }),
    ...(options && { options }),
    ...(multiSelect && { multiSelect }),
    ...(questions?.length && { questions }),
    ...(files?.length && { files }),
    ...(answerFiles === true && { answerFiles }),
    ...(optionDetails?.length && { optionDetails }),
    ...(category === 'credential' && { secret: true as const }),
    ...(secretName && { secretName }),
    ...(secretName && secretDestination && { secretDestination }),
    ...(secretName && fields?.length && site && { fields, site }),
    ...(category === 'integration' && providers?.length && { providers }),
    ...(category === 'integration' && credentials?.length && { credentials }),
    ...(category === 'computer' && desktop && { desktop }),
    ...(category === 'preference' && mexericaConnect && { mexericaConnect }),
    ...(category === 'preference' && mexericaSettings && { mexericaSettings }),
    ...(cloudKeys && { cloudKeys }),
    ...(snoozedUntil && { snoozedUntil }),
    ...(explain && { explain }),
    ...(revision !== undefined && { revision }),
    ...(category === 'preference' &&
      !planId &&
      !mexericaConnect &&
      !mexericaSettings && { ordinary: true as const }),
  }
}

/** A conversation's open questions, oldest first. */
export function conversationQuestions(
  conversation: Pick<AgentConversation, 'inputRequests'>,
): ReplyQuestion[] {
  return openInputRequests(conversation).map(requestQuestion)
}

const sameOptions = (a?: readonly string[], b?: readonly string[]) =>
  !a || !b || (a.length === b.length && a.every((option, index) => option === b[index]))

/**
 * The open request a question card asked: the one with the card's call id, else (a
 * native runtime's transcript keeps its own id) the oldest asking the same question
 * with the same options. A secret also needs the same secret name where the request
 * keeps one, and two open requests it could be is a tie that matches neither, so a
 * value never goes to the wrong one. The chat, side panel, Inbox and jump to question all use it.
 */
export function matchInputRequest(
  card: DecisionCardRef,
  questions: readonly ReplyQuestion[],
): ReplyQuestion | undefined {
  const byId = questions.find((open) => open.id === card.toolCallId || open.id === card.requestId)

  if (byId || card.question === undefined) return byId
  const same = questions.filter(
    (open) => open.question === card.question && sameOptions(open.options, card.options),
  )

  if (card.secretName === undefined) return same[0]
  const named = same.filter((open) => !open.secretName || open.secretName === card.secretName)

  return named.length === 1 ? named[0] : undefined
}

/** What a card's answer names as decisionReplyTo: its request, else its own call id. */
export function cardReplyId(
  card: DecisionCardRef,
  questions: readonly ReplyQuestion[] | undefined,
): string {
  return (questions && matchInputRequest(card, questions)?.id) ?? card.toolCallId
}

/**
 * Whether a decision card takes an answer, and if not, why. The open-question record
 * alone decides, as it does for the Inbox: a question in it stays answerable after
 * later messages and while a turn runs, and one it no longer lists (answered or
 * withdrawn) is closed, wherever its card sits. `loading` until the record is listed.
 */
export type CardAnswerState = 'open' | 'closed' | 'loading' | 'offline'

export function cardAnswerState(
  card: DecisionCardRef,
  openQuestions: readonly ReplyQuestion[] | undefined,
  canReply: boolean,
): CardAnswerState {
  if (!canReply) return 'offline'
  if (!openQuestions) return 'loading'

  return matchInputRequest(card, openQuestions) ? 'open' : 'closed'
}
