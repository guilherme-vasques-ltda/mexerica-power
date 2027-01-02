import type { AgentMessageMetadata } from '../../../api/agent-types'

/** The server's background-wake mark, accepted only on Berga's own message. */
export function bergaWakeOf(
  metadata: Partial<AgentMessageMetadata>,
): Pick<AgentMessageMetadata, 'bergaWake'> {
  const { source, sender, bergaWake } = metadata

  return source === 'agent.resource' &&
    sender?.id === 'berga' &&
    (bergaWake === 'quiet' || bergaWake === 'tell')
    ? { bergaWake }
    : {}
}
