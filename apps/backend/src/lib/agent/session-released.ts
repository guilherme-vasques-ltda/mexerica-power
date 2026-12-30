// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { isUpstreamRateLimit } from '@/lib/claude-code-preview/acp-refusal-notice'
import { AppError } from '@/lib/errors'
import { isShuttingDown } from '@/lib/lifecycle'
import { logError, logEvent } from '@/lib/observability'
import { claimRun, pingRedis } from '@/lib/redis'
import { computerWaitRecheckAt } from '@/mexerica/computer-wait/rules'
import { withoutResponsesAttachments } from '@/mexerica/engine/responses-attachments'
import { retireHeld } from '@/mexerica/queue-delivery/holds'
import { sweepStaleClaims } from '@/mexerica/steer-claim-store'

import { getConversationBySessionId } from './db'
import { enqueuePendingUserMessage } from './pending-messages'
import {
  hasQueuedTranscriptMessage,
  readPendingUserMessages,
  requeuePendingAtHead,
  scanQueuedSessions,
} from './pending-queue'
import { stopMeantFor } from './session-stopped'

import type { PendingUserMessage } from './pending-message-types'
import type { EndedTurn } from './session-stopped'

type QueuedTurnStarter = (userId: string, sessionId: string, released: boolean) => Promise<void>

// Installed at boot: the run locks that call this must not import the turn graph.
let startQueuedTurn: QueuedTurnStarter | null = null

export function installQueuedTurnStarter(start: QueuedTurnStarter | null): void {
  startQueuedTurn = start
}

const MIN_RETRY_MS = 2_000
const MAX_RETRY_MS = 30_000
const QUICK_REFUSALS = 3
const REFUSED_WAIT_MS = 5 * 60_000
const OWN_RELEASE_MS = 5_000
// A reset can come early (a raised limit) with nothing to release the queue; look hourly.
const USAGE_WAIT_MS = 60 * 60_000

/** What a retry waits for, when its end is announced: the runtime's own turn, or a held send. */
type Announced = 'runtime' | 'computer'
type Wait = { timer?: ReturnType<typeof setTimeout>; delayMs: number; on?: Announced }

const backoff = new Map<string, Wait>()
const backoffKey = (userId: string, sessionId: string) => `${userId}:${sessionId}`

function start(userId: string, sessionId: string, released = false): void {
  const run = startQueuedTurn

  // A draining replica cannot start a run; the queue waits for the next turn.
  if (!run || isShuttingDown()) return
  void (async () => {
    if (await hasQueuedTranscriptMessage(userId, sessionId))
      await withoutResponsesAttachments(() => run(userId, sessionId, released))
  })().catch(async (error: unknown) => {
    const fields = { user_id: userId, session_id: sessionId }

    // Expected, and already reported to whoever sent the messages (runTurn).
    if (error instanceof AppError && error.code === 'runtime_offline')
      logEvent('warn', 'agent.pending_messages.queued_turn_offline', fields)
    // A move holds the session and refuses it for now; its own release starts the queue there.
    else if (error instanceof AppError && error.code === 'runtime_not_accepting_message')
      logEvent('info', 'agent.pending_messages.queued_turn_moving', fields)
    else {
      // Best effort: a failed lookup must not hide the failure being logged.
      const team = await getConversationBySessionId(sessionId).catch(() => null)

      logError(
        'agent.pending_messages.queued_turn_failed',
        error,
        { ...fields, team_id: team?.teamId },
        isUpstreamRateLimit(error) ? 'warn' : 'error',
      )
    }
  })
}

/**
 * A session's run or claim was let go. Whatever was queued behind it starts
 * the next turn. Both locks call this, and only the last one to go can claim.
 * While a retry is scheduled, that retry starts it instead. `released` is false
 * when nothing was let go (a message joined an idle queue): a head waiting out a
 * refusal keeps waiting.
 */
export function sessionReleased(userId: string, sessionId: string, released = true): void {
  if (!backoff.get(backoffKey(userId, sessionId))?.timer) start(userId, sessionId, released)
}

/** What a scheduled retry waits for is over: the queue starts now instead. Any other retry stays. */
function startInsteadOfRetry(userId: string, sessionId: string, over: Announced): void {
  const key = backoffKey(userId, sessionId)
  const entry = backoff.get(key)

  if (entry?.on === over) {
    clearTimeout(entry.timer)
    backoff.delete(key)
  }
  sessionReleased(userId, sessionId)
}

/**
 * A turn the runtime started by itself ended and its reply is stored, so a retry scheduled because
 * the runtime was busy is not waited for. Only this says the runtime may be free now: a claim let
 * go, or a message that only joined the queue, uses sessionReleased, or each one would ask the
 * runtime again. A Stop meant for that turn leaves the message to its retry, also one that arrives
 * just after the turn ended.
 */
export async function runtimeTurnEnded(
  userId: string,
  sessionId: string,
  turn: EndedTurn,
): Promise<void> {
  if (await stopMeantFor(userId, sessionId, turn)) return
  // Read only now: a try that failed meanwhile keeps its own wait.
  if (backoff.get(backoffKey(userId, sessionId))?.on === 'runtime')
    startInsteadOfRetry(userId, sessionId, 'runtime')
}

/** A send held for its computer was settled, or may go on: so may what waited behind it. */
export function computerWaitEnded(userId: string, sessionId: string): void {
  startInsteadOfRetry(userId, sessionId, 'computer')
}

/**
 * The queue could not run now. Look again later, waiting longer each time. `on` when the end of
 * what it waits for is announced, which then ends the wait. A failed try takes that away from a
 * retry already scheduled, so its own wait is not cut short.
 */
export function retryQueuedTurn(userId: string, sessionId: string, on?: Announced): void {
  const key = backoffKey(userId, sessionId)
  const entry = backoff.get(key)

  if (entry?.timer) {
    if (!on || entry.on) entry.on = on

    return
  }
  const delayMs = Math.min((entry?.delayMs ?? MIN_RETRY_MS / 2) * 2, MAX_RETRY_MS)
  const timer = setTimeout(() => {
    backoff.set(key, { delayMs })
    start(userId, sessionId)
  }, delayMs)

  timer.unref()
  backoff.set(key, { timer, delayMs, on })
}

/** A queued turn started or the queue emptied: the next wait starts short again. */
export function queuedTurnSettled(userId: string, sessionId: string): void {
  const key = backoffKey(userId, sessionId)

  if (!backoff.get(key)?.timer) backoff.delete(key)
}

/** Retries if anything is queued or Redis cannot be read; otherwise marks the queue settled. */
export async function settleQueueEpochFailure(
  userId: string,
  sessionId: string,
  pending: readonly PendingUserMessage[],
): Promise<void> {
  if (pending.length > 0 || (await readPendingUserMessages(userId, sessionId))?.length !== 0)
    retryQueuedTurn(userId, sessionId)
  else queuedTurnSettled(userId, sessionId)
}

/** Schedules a retry when claiming a session fails during a Redis read/write outage. */
export async function retryOnRedisOutage(userId: string, sessionId: string): Promise<boolean> {
  if (
    !config.redis.enabled ||
    ((await readPendingUserMessages(userId, sessionId)) !== null && (await pingRedis()))
  )
    return false
  retryQueuedTurn(userId, sessionId)

  return true
}

/**
 * A turn took these messages and could not run them. They go back to the
 * front, each counted, and the queue retries after a wait rather than on the
 * release that follows. Only the head's count sets that wait. A head held by
 * the usage limit says so, with its reset when known, until its next try.
 * `waiting` when the head never left the queue (requeuePendingAtHead).
 */
export async function requeueTurnQueue(
  userId: string,
  sessionId: string,
  carried: PendingUserMessage[],
  queued?: PendingUserMessage,
  usage?: PendingUserMessage['usageHold'] | false,
  waiting = false,
  expectedEpoch?: number,
): Promise<void> {
  carried = carried.map((entry) => ({ ...entry, offlineSince: undefined }))
  if (!queued) {
    // Counted: the turn may have been told its agent had them (queue-delivery).
    for (const entry of carried)
      if (
        await enqueuePendingUserMessage(userId, sessionId, {
          ...entry,
          attempts: (entry.attempts ?? 0) + 1,
        })
      )
        await retireHeld(userId, sessionId, new Set([entry.id]))

    return
  }
  // A try that found the computer away is no refusal: the count starts over.
  const attempts = queued.offlineSince ? 1 : (queued.attempts ?? 0) + 1
  const now = Date.now()
  // Each try reads the whole history. A runtime still refusing after a few quick
  // ones is busy for minutes, so every replica's backstop and retry wait it out.
  // A known end of the wait, such as a usage reset, is waited out from the first try.
  const waited = attempts >= QUICK_REFUSALS
  const reset = Math.min(Date.parse((usage || undefined)?.until ?? ''), now + USAGE_WAIT_MS)
  // A send held for an offline computer (MEP-796) looks again now and then; its reconnect wakes it sooner.
  const held = queued.computerWait && queued.offlineSince ? queued.computerWait : undefined
  const retryAfter =
    reset > now
      ? new Date(reset).toISOString()
      : (held && computerWaitRecheckAt(held, now)) ||
        (waited && new Date(now + REFUSED_WAIT_MS).toISOString()) ||
        undefined

  // A refused turn already closed its stream with `queued` + `atlas-stream-done`,
  // and clients ignore any activeRun whose streamId already ended. Rotate the
  // queued item's streamId in place so queue routes, the reorder guard, activeRun,
  // and the retry run all share one fresh stream id.
  const chat = queued.chat ? { ...queued.chat, streamId: randomUUID() } : undefined

  // A waiting head is the backstop's to start, or a release's.
  if (!retryAfter) retryQueuedTurn(userId, sessionId)
  // Counted, each one runs on the retry even if the refused turn's copy is still stored (turn-history).
  await requeuePendingAtHead(
    userId,
    sessionId,
    [
      {
        ...queued,
        ...(chat ? { chat } : {}),
        attempts,
        retryAfter,
        refusedAt: retryAfter && new Date(now).toISOString(),
        usageHold: usage || undefined,
      },
      ...carried.map((entry) => ({ ...entry, attempts: (entry.attempts ?? 0) + 1 })),
    ],
    waiting,
    expectedEpoch,
  )
}

/**
 * Whether the queue's head is waiting out a runtime that kept refusing it. A
 * release means the runtime is free, except the refused turn's own releases
 * (its run's and its claim's), which come in the moments after the refusal.
 */
export function waitingOutRefusal(head: PendingUserMessage | undefined, released: boolean) {
  const until = Date.parse(head?.retryAfter ?? '')
  const refusedAt = Date.parse(head?.refusedAt ?? '')

  return until > Date.now() && (!released || Date.now() - refusedAt < OWN_RELEASE_MS)
}

// A rollout drops in-process retries. This re-finds queues nothing else will
// start, at most once per session per interval and never while a retry waits.
const BACKSTOP_MS = 10_000
const lastBackstop = new Map<string, number>()

// Under the 2 s handoff tick, so each tick one replica reads the shared index.
const SWEEP_CLAIM_MS = 1_500

/** Called on a periodic tick: start one batch of the queues left waiting. */
export async function sweepQueuedSessions(cursor: string): Promise<string> {
  const shared = await claimRun('atlas:agentrun-pending-sweep', SWEEP_CLAIM_MS)

  // A steer's reservation nobody settled waits again (MEP-227).
  if (shared)
    await sweepStaleClaims().catch((error: unknown) =>
      logError('agent.steer_claims.sweep_failed', error),
    )
  const page = await scanQueuedSessions(cursor, shared)
  const now = Date.now()

  if (lastBackstop.size > 10_000) lastBackstop.clear()
  for (const { userId, sessionId } of page.sessions) {
    const key = backoffKey(userId, sessionId)

    if (backoff.get(key)?.timer || now - (lastBackstop.get(key) ?? 0) < BACKSTOP_MS) continue
    lastBackstop.set(key, now)
    start(userId, sessionId)
  }

  return page.cursor
}
