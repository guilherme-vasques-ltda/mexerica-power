// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

/** AX timestamps and deadlines use the main process's performance.now() clock. */
export const AX_GEOMETRY_TTL_MS = 1000

const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export function driverFrame(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const box = value as Record<string, unknown>

  return number(box.x) && number(box.y) && number(box.w) && number(box.h) && box.w > 0 && box.h > 0
    ? { x: box.x, y: box.y, width: box.w, height: box.h }
    : undefined
}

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
