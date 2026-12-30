import type { AgentConversation } from '../../api/agent-types.ts'

/** How often a list that may change at any moment is read. */
export const LIVE_POLL_MS = 4_000
// The server takes the person for gone from this computer 9 s after the last read of a focused
// window, and then sends the notice to the phone too.
const FOCUSED_POLL_MS = 7_000
const AWAY_POLL_MS = 10_000
const CALM_AFTER_MS = 60_000

// Teams whose changes are pushed, with the time of the last one.
const heard = new Map<string, number>()

const calm = (teamId: string, now: number) => now - (heard.get(teamId) ?? Infinity) >= CALM_AFTER_MS

/** The team's changes are pushed from now on. */
export const followPace = (teamId: string, now = Date.now()) => heard.set(teamId, now)

/** The push went away: only the poll finds anything. */
export const leavePace = (teamId: string) => heard.delete(teamId)

/** Something changed in the team. True when its lists were being read slowly, so are behind. */
export function wakeList(teamId: string, now = Date.now()): boolean {
  if (!heard.has(teamId)) return false
  const slow = calm(teamId, now)

  heard.set(teamId, now)

  return slow
}

/**
 * How long until a team's list is read again. While nothing runs and nothing changed for a minute
 * it is read less often: the first change pushed, a turn starting included, has it read at once.
 */
export function listPollMs(
  teamId: string,
  rows: readonly AgentConversation[] | undefined,
  now = Date.now(),
): number {
  const live = rows?.some(
    ({ runtimeState }) => runtimeState?.state === 'active' || runtimeState?.requestPending,
  )

  if (!rows || live || !calm(teamId, now)) return LIVE_POLL_MS

  return document.hasFocus() ? FOCUSED_POLL_MS : AWAY_POLL_MS
}
