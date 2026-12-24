// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

/** AX timestamps and deadlines use the main process's performance.now() clock. */
export const AX_GEOMETRY_TTL_MS = 1000

export function isFreshGeometry(expiresAt: number, now: number): boolean {
  return Number.isFinite(expiresAt) && now < expiresAt && expiresAt - now <= AX_GEOMETRY_TTL_MS
}

export function overlayClock(now: () => number) {
  let points: number | undefined
  let mark: number | undefined

  return {
    reset() {
      points = undefined
      mark = undefined
    },
    ready(uptime: number) {
      const offset = uptime - now()

      points = Math.min(points ?? offset, offset)
      mark = offset
    },
    received(uptime: unknown) {
      if (typeof uptime !== 'number' || !Number.isFinite(uptime) || uptime < 0) return
      const offset = uptime - now()

      mark = Math.max(mark ?? offset, offset)
    },
    points: () => points,
    mark: () => mark,
  }
}
