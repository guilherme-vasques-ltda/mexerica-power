// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { agentHostAway } from '@/lib/claude-code-preview/openab-acp-connect'
import { accountUnchecked } from '@/lib/claude-code-preview/runtime-refusal'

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

export const reconnecting = (error: unknown, message: PendingUserMessage) =>
  (agentHostAway(error) || accountUnchecked(error)) && withinOfflineGrace(message)

/** A thread whose runner started may have acted. One the host never took did not. */
export const undeliveredLead = (source: string, started: boolean, error: unknown) =>
  source === 'agent.thread' && started && !agentHostAway(error) ? 'could not finish' : 'did not run'
