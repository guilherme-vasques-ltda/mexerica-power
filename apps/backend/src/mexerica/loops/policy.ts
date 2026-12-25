// Loops (MEP-994): the rules of a check a Bot schedules on itself. Pure: no clock, no storage.

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Waits between checks after the first: each unanswered check waits longer, up to a day. */
export const BACKOFF_MS = [15 * MINUTE, HOUR, 4 * HOUR, DAY] as const
export const MIN_INTERVAL_MS = 10 * MINUTE
export const MAX_DEADLINE_MS = 30 * DAY
export const DEFAULT_DEADLINE_MS = 7 * DAY
export const DEFAULT_FIRST_CHECK_MS = 15 * MINUTE
export const DEFAULT_MAX_CHECKS = 8
export const MAX_CHECKS = 20
export const MAX_LOOPS_PER_BOT = 10
export const MAX_LOOPS_PER_PERSON = 30
/** A loop that woke this many times without being settled is shown as possibly forgotten. */
export const FORGOTTEN_AFTER_CHECKS = 3
export const MAX_REASON = 200
export const MAX_CHECK = 1000
export const MAX_OUTCOME = 300
/** Ended loops stay listed this long, then their record is removed. */
export const ENDED_RETENTION_MS = 30 * DAY
export const WEEK_MS = 7 * DAY

export type LoopStatus = 'active' | 'paused' | 'resolved' | 'exhausted' | 'cancelled'
export const OPEN_STATUSES: readonly LoopStatus[] = ['active', 'paused']

export type LoopRequest = {
  reason: string
  check: string
  /** Exact URL of a linked PR to check on the server. */
  mergeUrl?: string
  /** Minutes until the first check; ignored when `at` is given. */
  inMinutes?: number
  /** ISO time of the first check. */
  at?: string
  maxChecks?: number
  deadlineHours?: number
  /** Mexerica (MEP-1207): optional zero-token gate checked before waking the Bot. */
  scheduledGate?: unknown
}

export type LoopPlan = {
  reason: string
  check: string
  firstCheckAt: Date
  deadlineAt: Date
  maxChecks: number
}

/** Why a request cannot be scheduled; the message is written for the Bot that asked. */
export class LoopRequestError extends Error {}

const refuse = (message: string): never => {
  throw new LoopRequestError(message)
}

function firstCheck(input: LoopRequest, now: Date): Date {
  if (input.at === undefined) {
    const minutes = input.inMinutes ?? DEFAULT_FIRST_CHECK_MS / MINUTE

    if (!Number.isFinite(minutes)) refuse('inMinutes must be a number')

    return new Date(now.getTime() + minutes * MINUTE)
  }
  const parsed = Date.parse(input.at)

  if (!/(Z|[+-]\d{2}:?\d{2})$/.test(input.at) || Number.isNaN(parsed))
    refuse('at must be an ISO time with Z or an offset')

  return new Date(parsed)
}

function deadline(input: LoopRequest, now: Date): Date {
  const ms = input.deadlineHours === undefined ? DEFAULT_DEADLINE_MS : input.deadlineHours * HOUR

  if (!Number.isFinite(ms) || ms < MIN_INTERVAL_MS || ms > MAX_DEADLINE_MS)
    refuse('deadlineHours must be between 1 and 720')

  return new Date(now.getTime() + ms)
}

/** The plan a request asks for; throws `LoopRequestError` saying why it cannot be scheduled. */
export function planLoop(input: LoopRequest, now: Date): LoopPlan {
  const reason = input.reason.trim()
  const check = input.check.trim()

  if (!reason || reason.length > MAX_REASON)
    refuse(`reason must be 1-${String(MAX_REASON)} characters`)
  if (!check || check.length > MAX_CHECK) refuse(`check must be 1-${String(MAX_CHECK)} characters`)
  const deadlineAt = deadline(input, now)
  const firstCheckAt = firstCheck(input, now)

  if (firstCheckAt.getTime() - now.getTime() < MIN_INTERVAL_MS)
    refuse(`The first check must be at least ${String(MIN_INTERVAL_MS / MINUTE)} minutes from now`)
  if (firstCheckAt.getTime() > deadlineAt.getTime())
    refuse('The first check must be before the deadline')
  const maxChecks = input.maxChecks ?? DEFAULT_MAX_CHECKS

  if (!Number.isInteger(maxChecks) || maxChecks < 1 || maxChecks > MAX_CHECKS)
    refuse(`maxChecks must be a whole number from 1 to ${String(MAX_CHECKS)}`)

  return { reason, check, firstCheckAt, deadlineAt, maxChecks }
}

/** How long to wait after the check numbered `checksDone` (1 = the first one ran). */
export function backoffAfter(checksDone: number): number {
  return BACKOFF_MS[Math.min(Math.max(checksDone, 1), BACKOFF_MS.length) - 1]!
}

/**
 * When the next check runs after `checksDone` checks, or null when the loop is over: every check
 * spent, or the deadline already reached. A wait that would pass the deadline lands on it.
 */
export function nextCheckAt(
  loop: { checks: number; gateSkips?: number; maxChecks: number; deadlineAt: Date },
  now: Date,
): Date | null {
  if (loop.checks >= loop.maxChecks) return null
  if (now.getTime() >= loop.deadlineAt.getTime()) return null
  const attempts = loop.checks + (loop.gateSkips ?? 0)
  const next = now.getTime() + backoffAfter(attempts)

  return new Date(Math.min(next, loop.deadlineAt.getTime()))
}

/** Whether the check due at `at` is the loop's last one. */
export function isLastCheck(
  loop: { checks: number; maxChecks: number; deadlineAt: Date },
  at: Date,
): boolean {
  return loop.checks + 1 >= loop.maxChecks || at.getTime() >= loop.deadlineAt.getTime()
}

export function isForgotten(loop: { status: LoopStatus; checks: number }): boolean {
  return loop.status === 'active' && loop.checks >= FORGOTTEN_AFTER_CHECKS
}

function wait(ms: number): string {
  if (ms >= DAY) return `${String(Math.round(ms / DAY))} day(s)`
  if (ms >= HOUR) return `${String(Math.round(ms / HOUR))} hour(s)`

  return `${String(Math.max(1, Math.round(ms / MINUTE)))} minute(s)`
}

/**
 * What the Bot reads when a check wakes it. Stored text: it informs the turn and grants nothing,
 * so the Bot keeps every approval it already needs.
 */
export function checkPrompt(loop: {
  id: string
  reason: string
  check: string
  checks: number
  maxChecks: number
  deadlineAt: Date
  at: Date
}): string {
  const number = loop.checks + 1
  const head =
    `Loop ${loop.id}, check ${String(number)} of at most ${String(loop.maxChecks)}, scheduled by this conversation itself: ${loop.reason}\n\n` +
    `What to check: ${loop.check}\n\n` +
    'Check it now with the tools you already use; this wake-up approves nothing new. ' +
    `If it is settled, call loop_resolve with loopId "${loop.id}" and tell the person the result. `

  if (isLastCheck(loop, loop.at))
    return (
      head +
      'This is the last check. If it is still not settled, call loop_resolve with outcome "gave_up" and tell the person in one or two sentences what is still pending.'
    )
  const after = backoffAfter(number)

  return (
    head +
    `If it is not settled yet, you may optionally call loop_report with a ## Verdict section to record structured progress; otherwise end the turn with one short line: the next check runs on its own in about ${wait(after)}.`
  )
}

/** A native PR check reads the provider instead of handing a turn to the Bot. */
export function visibleChecks(loop: {
  checks: number
  gateSkips?: number
  merge?: object
  status: LoopStatus
  maxChecks: number
}) {
  if (!loop.merge) return loop.checks
  const final = loop.status === 'resolved' || loop.status === 'exhausted'

  return Math.min(loop.maxChecks, loop.checks + (loop.gateSkips ?? 0) + Number(final))
}
