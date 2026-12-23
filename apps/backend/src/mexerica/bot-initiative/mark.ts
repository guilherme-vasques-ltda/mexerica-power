/**
 * Says that a Bot started this message on its own, and why (MEP-1769), so the app can explain it and
 * offer to stop it. Written only by the server and only to be shown.
 */
export type InitiativeMark = { reason: string }

const MAX_REASON = 200

/** The mark as a stored post keeps it: on a Bot's post, whole or not at all. */
export function keptInitiativeMark(metadata: { source?: unknown; initiative?: unknown }): {
  initiative?: InitiativeMark
} {
  const reason = (metadata.initiative as Partial<InitiativeMark> | null | undefined)?.reason

  return metadata.source === 'agent.thread' && typeof reason === 'string' && reason
    ? { initiative: { reason: reason.slice(0, MAX_REASON) } }
    : {}
}
