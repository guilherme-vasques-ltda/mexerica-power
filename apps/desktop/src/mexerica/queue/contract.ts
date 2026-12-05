/** What the server announces for the chat's message queue (MEP-162). An old server announces nothing. */
export type QueueCapabilities = {
  /** A message sent while the agent works waits for the turn to end; Send now steers. */
  queueFirst: boolean
  reorder: boolean
}

export const NO_QUEUE_CAPABILITIES: QueueCapabilities = {
  queueFirst: false,
  reorder: false,
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

/** Only `true` turns a part on: a missing key, an old server or a strange answer leaves it off. */
export function parseQueueCapabilities(value: unknown): QueueCapabilities {
  const body = record(value)

  return {
    queueFirst: body?.queueFirst === true,
    reorder: body?.queueReorder === true,
  }
}
