/** Only these reasons say the message never ran; a turn that started or was cut off may have. */
const NEVER_RAN = ['did not run', 'was not sent']

/** Goes on the notice the sender gets, so the exchange can tell which message it is about. */
export const undeliveredMark = (reason: string, messageId: string) =>
  NEVER_RAN.some((lead) => reason.startsWith(lead)) ? { mexericaUndeliveredId: messageId } : {}

export function keptUndeliveredMark(metadata: {
  source?: unknown
  sender?: { id?: unknown }
  mexericaUndeliveredId?: unknown
}) {
  return metadata.source === 'agent.resource' &&
    metadata.sender?.id === 'nuphos' &&
    typeof metadata.mexericaUndeliveredId === 'string' &&
    metadata.mexericaUndeliveredId
    ? { mexericaUndeliveredId: metadata.mexericaUndeliveredId }
    : {}
}
