import { useMemo } from 'react'

import { locateChatTarget } from '../../components/agent/panel/chatTarget'
import { isOwnMessage } from '../../components/agent/panel/conversationFollow'
import { isShownMessage } from '../../components/agent/panel/turnBoundaries'
import { pendingToolApprovals } from '../../components/channels/toolApprovals'
import { runtimeIsExecuting } from '../../lib/runtimeExecution'
import { useWorkPlan } from '../bot-plan/useWorkPlan'
import { filesOf, turnsVersion, useTurns } from '../chat/checkpoints/useCheckpoints'
import { jumpToMessage } from '../chat-quote/jumpToMessage'

import { useWhereYouLeftOff } from './useWhereYouLeftOff'
import { WhereYouLeftOffCard } from './WhereYouLeftOffCard'

import type { Message, Tab } from '../../components/agent/panel/model'
import type { ReplyQuestion } from '../../components/agent/panel/replyTarget'
import type { SeenMessage } from './rule'
import type { WhereYouLeftOffFacts } from './WhereYouLeftOffCard'
import type { ReactNode } from 'react'

const NO_MESSAGES: Message[] = []

const textOf = (message: Message) =>
  message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')

/** The card of a Task, or null with nothing to say. `box` is the element of its message box. */
export function useTaskWhereYouLeftOff({
  tab,
  teamId,
  userId,
  visible,
  questions,
  box,
}: {
  tab: Tab | null
  teamId: string | undefined
  userId: string | undefined
  visible: boolean
  questions: readonly ReplyQuestion[] | undefined
  box: HTMLElement | null
}): ReactNode {
  const stored = tab?.messages ?? NO_MESSAGES
  const foreign = tab?.foreign
  const messages = useMemo(
    () =>
      stored.filter(isShownMessage).map((message): SeenMessage => ({
        id: message.id,
        at: message.createdAt ?? 0,
        mine: isOwnMessage(message, userId, foreign),
        text: message.role === 'user' ? textOf(message) : '',
      })),
    [stored, userId, foreign],
  )
  const asked = tab?.readOnly ? [] : (questions ?? [])
  const approvals =
    tab && !tab.readOnly && !foreign
      ? pendingToolApprovals(tab.runtimeState, tab.approvalCards)
      : []
  const running = Boolean(tab && (tab.streaming || runtimeIsExecuting(tab.runtimeState)))
  const back = useWhereYouLeftOff({
    userId,
    sessionId: tab?.sessionId,
    visible,
    messages,
    hasEarlier: (tab?.historyBaseIndex ?? 0) > 0,
    asks: [...asked.map(({ id }) => id), ...approvals.map(({ waitId }) => waitId)],
    busy: running && !tab?.runtimeState?.requests?.length,
    writing: running,
    unavailable: Boolean(tab?.error || tab?.archived),
  })

  if (!back || !tab || !teamId) return null
  const { brief, since, dismiss } = back
  const first = brief.fresh[0]
  const [question] = asked
  const [approval] = approvals

  return (
    <TaskCard
      key={tab.sessionId}
      tab={tab}
      teamId={teamId}
      since={since}
      brief={brief}
      approvals={asked.length === 0}
      onDismiss={dismiss}
      onFirstFresh={() => {
        const page = box?.parentElement
        const message = first && page?.querySelector(`[data-message-id="${CSS.escape(first)}"]`)

        if (message)
          jumpToMessage(first, { scrollRoot: message.closest('[data-quote-scroll-root]') })
      }}
      onAsk={() => {
        const target = question
          ? { toolCallId: question.id, question: question.question, options: question.options }
          : { toolCallId: approval?.toolCallId }

        if (box?.parentElement) locateChatTarget(box.parentElement, target)
      }}
    />
  )
}

/** Reads the files and the steps only while there is a card to put them in. */
function TaskCard({
  tab,
  teamId,
  since,
  ...card
}: Omit<WhereYouLeftOffFacts, 'replies' | 'files' | 'steps' | 'pulls'> & {
  tab: Tab
  teamId: string
  since: number
}) {
  const turns = useTurns(tab.readOnly ? undefined : tab.sessionId, turnsVersion(tab))
  const plan = useWorkPlan(teamId, tab.sessionId, false)
  const files = turns
    .filter((turn) => !turn.undone && turn.endedAt > since)
    .reduce((total, turn) => total + filesOf(turn), 0)
  const planned = plan?.message?.id
  const at = tab.messages.find(({ id }) => id === planned)?.createdAt ?? 0
  const fresh = plan && planned && !plan.running && card.brief.fresh.includes(planned)

  return (
    <WhereYouLeftOffCard
      {...card}
      replies
      files={files}
      pulls={{ teamId, sessionId: tab.sessionId, since }}
      steps={fresh ? { items: plan.items, at } : undefined}
    />
  )
}
