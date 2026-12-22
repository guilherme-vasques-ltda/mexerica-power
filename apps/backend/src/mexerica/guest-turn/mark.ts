/**
 * Says that a public Bot posted from its guest turn (MEP-1555), so the apps can label it. Written
 * only by the server and only to be shown: nothing reads it to decide what a Bot may do.
 */
export const GUEST_MARK = { guest: true } as const

/** The mark as a stored post keeps it: on a Bot's post, whole or not at all. */
export function keptGuestMark(metadata: { source?: unknown; guest?: unknown }) {
  return metadata.source === 'agent.thread' && metadata.guest === true ? GUEST_MARK : {}
}
