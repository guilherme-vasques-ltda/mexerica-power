import { useMemo, useRef } from 'react'

import { parseMessageMetadata } from '../../components/agent/panel/messageMetadata'
import { textOf } from '../../components/channels/channelReply'
import { showBotQuestion } from '../../components/channels/showBotQuestion'
import { runtimeTypingIn } from '../../lib/runtimeExecution'
import { jumpToMessage } from '../chat-quote/jumpToMessage'
import { useReturnReminderCard } from '../return-reminder/ReturnReminderCard'

import { useWhereYouLeftOff } from './useWhereYouLeftOff'
import { WhereYouLeftOffCard } from './WhereYouLeftOffCard'

import type { AgentConversationDetail } from '../../api'
import type { RuntimeExecution } from '../../lib/runtimeExecution'
import type { BotChatPlan } from '../bot-plan/chatPlan'
import type { SeenMessage } from './rule'
import type { ReactNode, RefObject } from 'react'

/** The card of a chat with a Bot or a group, or null with nothing to say. */
export function useChatWhereYouLeftOff({
  teamId,
  channelId,
  bot,
  userId,
  visible,
  detail,
  runtimeState,
  questions,
  approvals,
  plan,
  scrollRef,
}: {
  teamId: string
  channelId: string
  /** The Bot's own conversation, which holds its pull requests; a group has none. */
  bot: string | null | undefined
  userId: string
  visible: boolean
  detail: AgentConversationDetail | null
  runtimeState: RuntimeExecution | undefined
  /** The questions and approvals as the chat draws them. */
  questions: readonly { key: string }[]
  approvals: readonly { key: string; expired?: boolean }[]
  /** The Bot's checklist, and the message it was written with. */
  plan: Extract<BotChatPlan, { state: 'ended' }> | null
  scrollRef: RefObject<HTMLElement | null>
}): ReactNode {
  const shown = useRef(0)
  const stored = detail?.messages
  const messages = useMemo(
    () =>
      (stored ?? []).map((message): SeenMessage => {
        const meta = parseMessageMetadata(message.metadata)
        const mine = meta?.sender.type === 'user' && meta.sender.id === userId

        return {
          id: message.id,
          at: Date.parse(meta?.sentAt ?? message.createdAt ?? '') || 0,
          mine,
          text: mine ? textOf(message) : '',
        }
      }),
    [stored, userId],
  )
  const asked = questions.filter(({ key }) => key !== 'choose-access')
  const back = useWhereYouLeftOff({
    userId,
    sessionId: channelId,
    visible,
    messages,
    hasEarlier: (detail?.messagesFirstIndex ?? 0) > 0,
    asks: [...asked, ...approvals.filter(({ expired }) => !expired)].map(({ key }) => key),
    busy: runtimeTypingIn(runtimeState, channelId) && !runtimeState?.requests?.length,
    unavailable: Boolean(detail?.archivedAt),
  })

  const scope =
    detail && !detail.readOnly && !detail.archivedAt
      ? { userId, teamId, sessionId: channelId }
      : undefined
  const reminder = useReturnReminderCard(scope, visible)

  if (!back) {
    if (!reminder) return null

    return reminder
  }
  const { brief, since, dismiss } = back
  const first = brief.fresh[0]
  const steps = plan && brief.fresh.includes(plan.after) ? plan : null

  return (
    <>
      {reminder}
      <WhereYouLeftOffCard
        brief={brief}
        replies={false}
        pulls={bot ? { teamId, sessionId: bot, since } : undefined}
        approvals={asked.length === 0}
        steps={
          steps
            ? {
                items: steps.items,
                partial: steps.partial,
                at: messages.find(({ id }) => id === steps.after)?.at ?? 0,
              }
            : undefined
        }
        onDismiss={dismiss}
        onFirstFresh={() => first && jumpToMessage(first, { scrollRoot: scrollRef.current })}
        onAsk={() => {
          showBotQuestion(scrollRef.current, teamId, '', undefined, shown.current)
          shown.current += 1
        }}
      />
    </>
  )
}
