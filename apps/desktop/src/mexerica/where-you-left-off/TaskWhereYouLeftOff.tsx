import { useMemo, useRef } from 'react'

import { locateChatTarget } from '../../components/agent/panel/chatTarget'
import { isOwnMessage } from '../../components/agent/panel/conversationFollow'
import { serverHasConversation } from '../../components/agent/panel/sessionActions'
import { isShownMessage } from '../../components/agent/panel/turnBoundaries'
import { waitingToolApprovals } from '../../components/channels/toolApprovals'
import { runtimeIsExecuting } from '../../lib/runtimeExecution'
import { jumpToMessage } from '../chat-quote/jumpToMessage'
import { useReturnReminderCard } from '../return-reminder/ReturnReminderCard'

import { TaskCard } from './TaskCard'
import { useWhereYouLeftOff } from './useWhereYouLeftOff'

import type { Message, Tab } from '../../components/agent/panel/model'
import type { ReplyQuestion } from '../../components/agent/panel/replyTarget'
import type { SeenMessage } from './rule'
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
      ? waitingToolApprovals(tab.runtimeState, tab.approvalCards)
      : []
  const shown = useRef(0)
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

  const scope =
    tab &&
    userId &&
    teamId &&
    !tab.error &&
    !tab.archived &&
    !tab.readOnly &&
    serverHasConversation(tab)
      ? { userId, teamId, sessionId: tab.sessionId }
      : undefined
  const reminder = useReturnReminderCard(scope, visible)

  if (!back || !tab || !teamId) {
    if (!reminder) return null

    return reminder
  }
  const { brief, since, dismiss } = back
  const first = brief.fresh[0]

  return (
    <>
      {reminder}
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
          const targets = [
            ...asked.map(({ id, question, options }) => ({ toolCallId: id, question, options })),
            ...approvals.map(({ toolCallId }) => ({ toolCallId })),
          ]
          const target = targets[shown.current % targets.length]

          // Each press goes to the next one, and back to the first after the last.
          shown.current += 1
          if (box?.parentElement && target) locateChatTarget(box.parentElement, target)
        }}
      />
    </>
  )
}
