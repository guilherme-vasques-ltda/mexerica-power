import { Check, Clock, X } from 'lucide-react'
import { useContext } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { CardConversationContext } from '../../components/agent/panel/connectCardContext'

import type { HTMLAttributes, ReactNode } from 'react'

const ICONS = { done: Check, refused: X, over: Clock }

/** A request once it is answered or over: one line, with what is left to do beside it. */
export function PocketLine({
  end,
  action,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  end: keyof typeof ICONS
  action?: ReactNode
}) {
  const agentId = useContext(CardConversationContext)?.sessionId
  const Icon = ICONS[end]

  return (
    <div {...props} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1 text-[12.5px]">
      {agentId && <AgentAvatar agentId={agentId} size={20} showBadge={false} still />}
      <Icon
        aria-hidden
        className={`size-3.5 shrink-0 ${end === 'done' ? 'text-status-success' : 'text-tertiary'}`}
      />
      <span className="min-w-0 flex-1 break-words text-secondary">{children}</span>
      {action}
    </div>
  )
}
