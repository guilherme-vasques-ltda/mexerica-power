/**
 * The server's mark on what a public Bot posts where a teammate brought it in without its owner
 * (MEP-1555). Only shown, never read as a permission. A server that predates it sends none.
 */
export function guestMarkOf(metadata: { source?: unknown; guest?: unknown }): { guest?: true } {
  return metadata.source === 'agent.thread' && metadata.guest === true ? { guest: true } : {}
}
