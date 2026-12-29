import type { AgentConversation } from '../../api/agent-types.ts'
import type { Message } from '../../components/agent/panel/model.ts'

export function isOwnedWork(row: AgentConversation | undefined, teamId: string, userId: string) {
  return (
    row?.teamId === teamId &&
    row.isOwner === true &&
    row.owner?.id === userId &&
    !row.kind &&
    !row.avatar &&
    !row.berga &&
    !row.triggerRun &&
    !row.external &&
    !row.activitySource?.linkedSlackThread
  )
}

export function initialRequest(
  page: { first: number; messages: readonly Message[] },
  userId: string,
) {
  const message = page.messages[0]
  const sender = message?.metadata?.sender

  if (
    page.first !== 0 ||
    !message ||
    message.role !== 'user' ||
    message.turnOrigin ||
    message.turnKind ||
    message.metadata?.source !== 'nuphos' ||
    message.metadata.requestId ||
    message.metadata.replyTo ||
    sender?.type !== 'user' ||
    sender.id !== userId ||
    sender.onBehalfOf ||
    sender.removed
  )
    return null

  return (
    message.parts
      .flatMap((part) => (part.type === 'text' ? [part.text] : []))
      .join('\n\n')
      .trim() || null
  )
}
