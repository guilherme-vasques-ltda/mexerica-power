import { CircleAlert } from 'lucide-react'

import { unconfirmedChatNotice } from '../../components/agent/panel/conversationCatchUp'

import { ConversationRefreshButton } from './ConversationRefreshButton'

export function ConversationDeliveryNotice({
  sessionId,
  error,
}: {
  sessionId: string
  error: string | null
}) {
  if (!error) return null
  if (error === unconfirmedChatNotice()) return <UnconfirmedMessageNotice sessionId={sessionId} />

  return (
    <div className="text-[13px] text-error bg-error/10 border border-error/20 rounded-md px-3 py-2">
      {error}
    </div>
  )
}

export function UnconfirmedMessageNotice({ sessionId }: { sessionId: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-surface-muted px-3 py-2 text-[13px] text-secondary">
      <div role="status" className="flex min-w-0 flex-1 items-start gap-2">
        <CircleAlert aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-warning" />
        <span>{unconfirmedChatNotice()}</span>
      </div>
      <ConversationRefreshButton sessionId={sessionId} />
    </div>
  )
}
