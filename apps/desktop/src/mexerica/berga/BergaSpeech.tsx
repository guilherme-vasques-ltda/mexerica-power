import { useId } from 'react'
import { ResponseCharts } from '../chat-ui/chartDates'
import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { AssistantMessage } from '../../components/agent/panel/AssistantMessage'
import { AskedContext, askedBefore } from '../delegation-card/asked'

import { BERGA_NAME } from './name'

import type { Tab } from '../../components/agent/panel/model'
import type { AgentProvider } from '../../types/runtime'
import type { ComponentProps, ReactNode } from 'react'

/** The catalog role whose art is Berga's face, as on its row at the top of the Bots list. */
const BERGA_AVATAR = 'berga'

/** A Bot's bubble in its chat (ChannelPost), worn by each answer Berga writes outside the work fold. */
const BUBBLE =
  '[&>div>.message-response]:w-fit [&>div>.message-response]:max-w-full [&>div>.message-response]:rounded-2xl [&>div>.message-response]:rounded-tl-md [&>div>.message-response]:bg-state-selected [&>div>.message-response]:px-3.5 [&>div>.message-response]:py-2'

export type BergaSpeaker = Pick<Tab, 'berga' | 'sessionId' | 'agentRuntime' | 'runtimeId'>

/**
 * In Berga's chat, what Berga says reads as a Bot's post does: its face with the badge of the
 * engine it runs on, its name above, its words in the Bot's bubble. `typing` is the line under
 * the chat while it works: the face moves and the line holds the step. Any other chat, or
 * `skip` (a reply folded into the activity), shows the children as they are.
 */
export function BergaSpeech({
  tab,
  provider,
  typing = false,
  skip = false,
  children,
}: {
  tab: BergaSpeaker
  /** The engine that wrote this reply, when the message says; else the chat's own. */
  provider?: AgentProvider
  typing?: boolean
  skip?: boolean
  children: ReactNode
}) {
  if (!tab.berga || skip) return <>{children}</>
  const face = (
    <AgentAvatar
      agentId={tab.sessionId}
      avatar={BERGA_AVATAR}
      provider={provider ?? tab.agentRuntime}
      runtimeId={tab.runtimeId}
      size={33}
      still={!typing}
      looping={typing}
    />
  )
  const name = <span className="truncate font-medium text-secondary">{BERGA_NAME}</span>

  if (typing)
    return (
      <div data-berga-speech="typing" className="flex w-full items-center gap-2.5">
        {face}
        <div className="flex min-w-0 flex-col gap-0.5 text-xs leading-4">
          {name}
          {children}
        </div>
      </div>
    )

  return (
    <div data-berga-speech="" className="flex w-full items-start gap-2.5">
      <div className="w-[33px] shrink-0">{face}</div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex max-w-full items-center px-1 text-xs leading-4">{name}</div>
        <div className={`min-w-0 ${BUBBLE}`}>{children}</div>
      </div>
    </div>
  )
}

/** An agent's reply in the conversation; in Berga's chat, spoken by Berga. */
export function BergaAssistantMessage({
  tab,
  ...props
}: { tab: BergaSpeaker & Partial<Pick<Tab, 'messages'>> } & ComponentProps<
  typeof AssistantMessage
>) {
  return (
    <BergaSpeech
      tab={tab}
      provider={props.message.metadata?.sender.agentRuntime}
      skip={props.activityHistory}
    >
      <ResponseCharts.Provider value={useId()}>
        <AskedContext.Provider
          value={tab.berga ? askedBefore(tab.messages ?? [], props.message.id) : undefined}
        >
          <AssistantMessage {...props} />
        </AskedContext.Provider>
      </ResponseCharts.Provider>
    </BergaSpeech>
  )
}

/** The status line under the conversation; in Berga's chat, Berga's typing line. */
export function BergaTyping({
  tab,
  className,
  children,
}: {
  tab: BergaSpeaker
  className?: string
  children: ReactNode
}) {
  return (
    <BergaSpeech tab={tab} typing>
      <div className={className}>{children}</div>
    </BergaSpeech>
  )
}
