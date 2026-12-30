// When a computer on the team's own instabox account pauses by itself. The team pays for every
// hour it stays on, so one nobody uses pauses, unless whoever manages it chose to keep it on.
import type { AgentDeviceBox } from '@/lib/agent/devices/store'

export const DEFAULT_IDLE_MINUTES = 15
export const MIN_IDLE_MINUTES = 5
export const MAX_IDLE_MINUTES = 60
/** The choice that never pauses it. */
export const ALWAYS_ON = 0

/** A computer on a plan, on the deployment's account, pauses after this long without use. */
export const PLAN_IDLE_MS = 10 * 60_000

/** A computer from before this rule joins it this long after its manager was told. */
export const NOTICE_MS = 7 * 86_400_000

type IdleBox = Pick<AgentDeviceBox, 'accountId' | 'idleMinutes' | 'idleNoticeAt'>

/** After how long without use it pauses now, in milliseconds; null while it does not. */
export function idleLimit(box: IdleBox, now: number): number | null {
  if (!box.accountId) return null
  if (box.idleMinutes !== undefined)
    return box.idleMinutes === ALWAYS_ON ? null : box.idleMinutes * 60_000

  return box.idleNoticeAt && now - box.idleNoticeAt.getTime() >= NOTICE_MS
    ? DEFAULT_IDLE_MINUTES * 60_000
    : null
}

export type IdleView = {
  /** 0 keeps it on. */
  minutes: number
  /** When the rule starts for a computer from before it; absent once it applies. */
  startsAt?: string
}

/** What whoever manages the computer is shown; undefined where the rule does not exist. */
export function idleView(box: IdleBox, now = Date.now()): IdleView | undefined {
  if (!box.accountId) return undefined
  if (box.idleMinutes !== undefined) return { minutes: box.idleMinutes }
  const startsAt = (box.idleNoticeAt?.getTime() ?? now) + NOTICE_MS

  return {
    minutes: DEFAULT_IDLE_MINUTES,
    ...(startsAt > now ? { startsAt: new Date(startsAt).toISOString() } : {}),
  }
}
