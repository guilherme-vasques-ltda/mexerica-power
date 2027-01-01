import { parseMessageMetadata } from './message-metadata'

const prefix = 'unreported-task-'

export const threadReportNoticeId = (childSessionId: string, wokeMessageId: string) =>
  `${prefix}${childSessionId}-${wokeMessageId}`

/** The message that asks a conversation again when its turn ended without an answer to its sender. */
export const threadReminderId = (sessionId: string, wokeMessageId: string) =>
  `thread-reminder-${sessionId}-${wokeMessageId}`

/** The server's notice to inspect an unreported child's outcome carries this reference. */
export function childFromThreadReportNotice(
  teamId: string,
  input: { id: string; metadata?: unknown },
) {
  const metadata = parseMessageMetadata(input.metadata)
  const path = `/teams/${teamId}/agent/`

  if (
    metadata?.source !== 'agent.resource' ||
    metadata.sender.type !== 'system' ||
    metadata.sender.id !== 'nuphos' ||
    !metadata.resourceUrl?.startsWith(path)
  )
    return undefined
  const child = metadata.resourceUrl.slice(path.length)
  const idPrefix = threadReportNoticeId(child, '')

  return /^[A-Za-z0-9_-]{1,128}$/u.test(child) &&
    input.id.startsWith(idPrefix) &&
    input.id.length > idPrefix.length
    ? child
    : undefined
}
