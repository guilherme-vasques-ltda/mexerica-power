// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

/** AX timestamps and deadlines use the main process's performance.now() clock. */
export const AX_GEOMETRY_TTL_MS = 1000

export function isFreshGeometry(expiresAt: number, now: number): boolean {
  return Number.isFinite(expiresAt) && now < expiresAt && expiresAt - now <= AX_GEOMETRY_TTL_MS
}
