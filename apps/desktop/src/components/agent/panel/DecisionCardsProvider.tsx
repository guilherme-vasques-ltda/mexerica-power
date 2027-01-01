// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMemo, useState } from 'react'

import { ApprovalSelection } from './ApprovalSelection'

import {
  AnsweredInChatContext,
  ClosedOptionDetailsContext,
  ApprovalCardsContext,
  AskedCardsContext,
  DecisionAnswersContext,
  WaitingAnswersContext,
  askedCards,
  decisionAnswers,
} from './decisionAnswers'

import type { AskedCard, DecisionAnswer } from './decisionAnswers'
import type { Tab } from './model'
import type { ReactNode } from 'react'

function sameAnswers(
  prev: Map<string, DecisionAnswer>,
  next: Map<string, DecisionAnswer>,
): boolean {
  if (prev.size !== next.size) return false
  for (const [key, value] of next) {
    const prior = prev.get(key)

    if (!prior) return false
    if (prior.option !== value.option || prior.by !== value.by) return false
  }

  return true
}

function sameAsked(prev: Map<string, AskedCard>, next: Map<string, AskedCard>): boolean {
  if (prev.size !== next.size) return false
  for (const [key, value] of next) {
    const prior = prev.get(key)

    if (!prior) return false
    if (
      prior.toolCallId !== value.toolCallId ||
      prior.input !== value.input ||
      prior.output !== value.output ||
      prior.askedAt !== value.askedAt
    ) {
      return false
    }
  }

  return true
}

function sameNotes(prev: Map<string, string>, next: Map<string, string>): boolean {
  if (prev.size !== next.size) return false
  for (const [key, value] of next) {
    if (prev.get(key) !== value) return false
  }

  return true
}

function useStableValue<T>(next: T, isEqual: (a: T, b: T) => boolean): T {
  const [value, setValue] = useState(next)

  if (!isEqual(value, next)) {
    setValue(next)

    return next
  }

  return value
}

/** A transcript's question cards and their answers, for the cards and notices drawn in it. */
export function DecisionCardsProvider({ tab, children }: { tab: Tab; children: ReactNode }) {
  const { messages, waitingAnswers: waiting, answeredInChat, approvalCards } = tab
  const { closedOptionDetails } = tab
  const details = useMemo(
    () => new Map(closedOptionDetails?.map((entry) => [entry.requestId, entry])),
    [closedOptionDetails],
  )
  const nextAnswers = useMemo(() => decisionAnswers(messages), [messages])
  const nextAsked = useMemo(() => askedCards(messages), [messages])
  const nextNotes = useMemo(
    () => new Map((waiting ?? []).map((entry) => [entry.requestId, entry.note])),
    [waiting],
  )
  const chat = useMemo(
    () => new Set(answeredInChat?.map(({ requestId }) => requestId)),
    [answeredInChat],
  )
  const approvals = useMemo(
    () => new Map(approvalCards?.map((card) => [card.waitId, card])),
    [approvalCards],
  )
  const answers = useStableValue(nextAnswers, sameAnswers)
  const asked = useStableValue(nextAsked, sameAsked)
  const notes = useStableValue(nextNotes, sameNotes)

  return (
    <DecisionAnswersContext.Provider value={answers}>
      <AskedCardsContext.Provider value={asked}>
        <WaitingAnswersContext.Provider value={notes}>
          <AnsweredInChatContext.Provider value={chat}>
            <ApprovalCardsContext.Provider value={approvals}>
              <ClosedOptionDetailsContext.Provider value={details}>
                <ApprovalSelection tab={tab}>{children}</ApprovalSelection>
              </ClosedOptionDetailsContext.Provider>
            </ApprovalCardsContext.Provider>
          </AnsweredInChatContext.Provider>
        </WaitingAnswersContext.Provider>
      </AskedCardsContext.Provider>
    </DecisionAnswersContext.Provider>
  )
}
