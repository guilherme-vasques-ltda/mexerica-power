// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Process-wide lifecycle state. The first SIGTERM/SIGINT only makes the readiness probe answer 503,
// so the load balancer sends new requests elsewhere. What still arrives until it does is served:
// refusing it at once lost messages (MEP-2656). `isShuttingDown` turns true after that grace.

let _leaving = false
let _shuttingDown = false

/** New traffic should go to another server; this one still takes what reaches it. */
export function isLeaving(): boolean {
  return _leaving
}

export function markLeaving(): void {
  _leaving = true
}

export function isShuttingDown(): boolean {
  return _shuttingDown
}

export function markShuttingDown(): void {
  _leaving = true
  _shuttingDown = true
}

/**
 * Abort reason for a run a draining replica lets go of. The runtime keeps the
 * turn going; another replica picks up its remaining output.
 */
export class RunHandoff extends Error {
  override name = 'RunHandoff'
}

/** Whether a draining replica let go of the run, as opposed to a person stopping it. */
export const isHandedOff = (signal: AbortSignal | undefined) => signal?.reason instanceof RunHandoff
