// Who is behind a message the product itself sends (MEP-1735): the person whose automation fired,
// who answered a Bot's question, or who wrote the post a chat's notice is about. Written only by the
// server. A notice without it has no known author, and nobody is guessed.
import type { MessageMetadata } from '@/lib/agent/message-metadata'

export function keptAskedBy(metadata: { source?: unknown; askedBy?: unknown }) {
  return metadata.source === 'agent.resource' &&
    typeof metadata.askedBy === 'string' &&
    metadata.askedBy
    ? { askedBy: metadata.askedBy }
    : {}
}

/** Where the posts a chat's notice brought start, so who wrote them can be told later. */
export const keptPostsFrom = (metadata: { source?: unknown; postsFrom?: unknown }) =>
  metadata.source === 'agent.resource' && Number.isSafeInteger(metadata.postsFrom)
    ? { postsFrom: metadata.postsFrom as number }
    : {}

/** On what one of the person's Bots brings another: someone else asked for that work, or may have. */
export const keptAskedByOthers = (metadata: { source?: unknown; askedByOthers?: unknown }) =>
  (metadata.source === 'agent.thread' || metadata.source === 'agent.resource') &&
  metadata.askedByOthers === true
    ? { askedByOthers: true as const }
    : {}

/** The turn work comes from, when it is started in the name of another Bot than the one that asked. */
export const keptAskedFrom = ({ askedFrom }: { askedFrom?: unknown }) => {
  const { sessionId, at } = (askedFrom ?? {}) as { sessionId?: unknown; at?: unknown }

  return typeof sessionId === 'string' && typeof at === 'string' && Number.isFinite(Date.parse(at))
    ? { askedFrom: { sessionId, at } }
    : {}
}

export const withAskedBy = (metadata: MessageMetadata, userId: string | undefined) =>
  userId ? { ...metadata, askedBy: userId } : metadata
