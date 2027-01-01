import type { AgentConversation } from '../../api/agent-types.ts'

/** How often a list that may change at any moment is read. */
export const LIVE_POLL_MS = 4_000
// The server takes the person for gone from this computer 9 s after the last read of a focused
// window, and then sends the notice to the phone too.
export const FOCUSED_POLL_MS = 7_000
const AWAY_POLL_MS = 10_000

// While every row's changes are pushed, a read only finds what the push missed. In a window in
// use, useAtDesk tells the server so in the reads' place.
export const REST_POLL_MS = 30_000
export const CALM_AFTER_MS = 15_000

// Teams whose changes are pushed, with the time of the last one.
const heard = new Map<string, number>()

const calm = (teamId: string, now: number) => now - (heard.get(teamId) ?? Infinity) >= CALM_AFTER_MS

// Teams whose lists are read too seldom to say that the person is here.
const resting = new Set<string>()

export const isResting = (teamId: string) => resting.has(teamId)

/**
 * How long until what shows beside the lists is read again: every `everyMs`, and half as often or
 * less while the lists rest. The change that wakes them has it read at once too.
 */
export const sidePollMs = (teamId: string, everyMs: number) =>
  isResting(teamId) ? Math.max(REST_POLL_MS, 2 * everyMs) : everyMs

/** Whether the server pushes the team's changes now. */
export const hearsChanges = (teamId: string) => heard.has(teamId)

/** The team's changes are pushed from now on. */
export const followPace = (teamId: string, now = Date.now()) => heard.set(teamId, now)

/** The push went away: only the poll finds anything. */
export function leavePace(teamId: string) {
  heard.delete(teamId)
  resting.delete(teamId)
}

/** Something changed in the team. True when its lists were being read slowly, so are behind. */
export function wakeList(teamId: string, now = Date.now()): boolean {
  if (!heard.has(teamId)) return false
  const slow = calm(teamId, now)

  heard.set(teamId, now)
  resting.delete(teamId)

  return slow
}

/**
 * How long until a team's list is read again. While nothing runs and nothing changed for a while
 * it is read less often: the first change pushed, a turn starting included, has it read at once.
 * It rests only when the server pushes the new activity of every row.
 */
export function listPollMs(
  teamId: string,
  rows: readonly AgentConversation[] | undefined,
  now = Date.now(),
): number {
  const live = rows?.some(
    ({ runtimeState }) => runtimeState?.state === 'active' || runtimeState?.requestPending,
  )

  resting.delete(teamId)
  if (!rows || live || !calm(teamId, now)) return LIVE_POLL_MS
  if (rows.every((row) => row.activityPushed)) {
    resting.add(teamId)

    return REST_POLL_MS
  }

  return document.hasFocus() ? FOCUSED_POLL_MS : AWAY_POLL_MS
}
