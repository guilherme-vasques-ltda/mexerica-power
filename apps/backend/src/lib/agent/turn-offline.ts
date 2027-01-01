// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import {
  agentHostAway,
  OpenAbConnectionClosedError,
} from '@/lib/claude-code-preview/openab-acp-connect'
import { OpenAbConnectionLostError } from '@/lib/claude-code-preview/openab-acp-errors'
import {
  accountUnchecked,
  isRuntimeRefusal,
  turnActed,
} from '@/lib/claude-code-preview/runtime-refusal'
import { AppError } from '@/lib/errors'

import type { PendingUserMessage } from './pending-messages'

// A computer's tunnel redials for a while after it drops, so a turn that finds it
// offline waits in the queue. One still offline after this is gone; its senders are told.
const OFFLINE_GRACE_MS = config.agent.turnOfflineGraceMs

/**
 * Whether `message` has waited on its computer for less than the grace. A send its sender
 * chose to hold for the computer (MEP-796) waits until its own deadline instead.
 */
export const withinOfflineGrace = (message: PendingUserMessage) =>
  message.computerWait
    ? Date.now() < Date.parse(message.computerWait.expiresAt)
    : Date.now() - Date.parse(message.offlineSince ?? new Date().toISOString()) < OFFLINE_GRACE_MS

/**
 * Since when a send has waited for its computer, when the connection closed before its prompt was
 * written (the only `runtime_offline` with that cause) and the grace has not passed.
 */
export const lostSendSince = (error: unknown, message?: PendingUserMessage) =>
  message &&
  error instanceof AppError &&
  error.code === 'runtime_offline' &&
  (error.cause instanceof OpenAbConnectionLostError ||
    error.cause instanceof OpenAbConnectionClosedError) &&
  withinOfflineGrace(message)
    ? (message.offlineSince ?? new Date().toISOString())
    : undefined

export const reconnecting = (error: unknown, message: PendingUserMessage) =>
  (agentHostAway(error) || accountUnchecked(error)) && withinOfflineGrace(message)

/** A turn that acted ran. So may a thread whose runner started, but not one the host never took. */
export const undeliveredLead = (source: string, started: boolean, error: unknown) =>
  turnActed(error) || (source === 'agent.thread' && started && !agentHostAway(error))
    ? 'could not finish'
    : 'did not run'

// Timed out, too early, rate limited: each passes with time, however long it takes.
const RETRYABLE_STATUS = new Set([408, 425, 429])

/**
 * A send that failed to start waits for another try when the failure can pass:
 * a busy or rate-limited runtime. Anything else, other 409s included
 * (an agent that is disabled or signed out, a declined computer), never will, so
 * its sender is told instead of the queue being held behind it.
 */
export const mayStartLater = (error: unknown) =>
  isRuntimeRefusal(error) || (error instanceof AppError && RETRYABLE_STATUS.has(error.status))

/**
 * A server error or an offline computer usually passes within moments. It is retried
 * only for the grace a reconnecting computer gets, as `runTurn` does; then the sender is told.
 */
export const passesSoon = (error: unknown) =>
  !(error instanceof AppError) || error.status >= 500 || error.code === 'runtime_offline'
