/** The question the server's own notice of an answer or a dismissal is about. */
export function keptDecisionId(metadata: {
  source?: unknown
  sender?: { id?: unknown }
  decisionId?: unknown
}) {
  return metadata.source === 'agent.resource' &&
    metadata.sender?.id === 'nuphos:decision' &&
    typeof metadata.decisionId === 'string' &&
    metadata.decisionId
    ? { decisionId: metadata.decisionId }
    : {}
}
