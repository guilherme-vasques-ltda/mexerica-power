import { NO_QUEUE_CAPABILITIES, parseQueueCapabilities } from '../../src/mexerica/queue/contract.ts'
import { callJson, teamQuery } from '../agent/http.ts'
import { authSession } from '../auth-session.ts'

import { withDraftFiles } from './computer-wait-files.ts'
import { offlineSendAnnounced, rememberOfflineSend } from './offline-announced.ts'

import type { ComputerWaitDraft } from '../../src/mexerica/computer-wait/contract.ts'
import type { QueueCapabilities } from '../../src/mexerica/queue/contract.ts'

const path = (sessionId: string, rest: string, teamId?: string) =>
  `/agent/conversations/${encodeURIComponent(sessionId)}/mexerica-queue/${rest}${teamQuery(teamId)}`

let known: QueueCapabilities = NO_QUEUE_CAPABILITIES

/** What the server announces; an old server, or any failure, turns everything off. */
export async function readQueueCapabilities(): Promise<QueueCapabilities> {
  const account = authSession.context()

  try {
    known = parseQueueCapabilities(await callJson('GET', '/agent/mexerica-queue/capabilities'))
    rememberOfflineSend(account, known.offlineSend === true)
  } catch {
    // With no connection, what this server last said about messages kept here still holds.
    known = {
      ...NO_QUEUE_CAPABILITIES,
      ...(offlineSendAnnounced(account) ? { offlineSend: true as const } : {}),
    }
  }

  return known
}

/** Puts this person's waiting messages in the order of `ids`; the server answers their new order. */
export function reorderQueue(sessionId: string, ids: string[], teamId?: string) {
  return callJson<{ ok: boolean; ids: string[] }>('POST', path(sessionId, 'order', teamId), {
    ids,
  })
}

const waitPath = (sessionId: string, waitId: string, teamId?: string) =>
  `/agent/conversations/${encodeURIComponent(sessionId)}/computer-waits/${encodeURIComponent(waitId)}/draft${teamQuery(teamId)}`

/**
 * A held send that did not run, in full, to put back in the composer, with its files copied to
 * this computer; reading it sends nothing (MEP-796).
 */
export const computerWaitDraft = async (sessionId: string, waitId: string, teamId?: string) =>
  withDraftFiles(
    await callJson<ComputerWaitDraft>('GET', waitPath(sessionId, waitId, teamId)),
    teamId,
  )

/** Its sender discards that draft. */
export const dismissComputerWaitDraft = (sessionId: string, waitId: string, teamId?: string) =>
  callJson<{ ok: boolean }>('DELETE', waitPath(sessionId, waitId, teamId))

/**
 * Holds this person's ordinary queued message up to 24 hours for its offline computer, in the
 * place it already has. The same intent on a retry answers the same hold.
 */
export const promoteQueuedMessage = (
  sessionId: string,
  messageId: string,
  intentId: string,
  teamId?: string,
  expectedRuntimeId?: string,
) =>
  callJson<{ status: string; waitId: string; expiresAt: string; serverNow: string }>(
    'POST',
    `/agent/conversations/${encodeURIComponent(sessionId)}/queue/${encodeURIComponent(messageId)}/computer-wait${teamQuery(teamId)}`,
    {
      intentId,
      ...(teamId ? { teamId } : {}),
      ...(expectedRuntimeId ? { expectedRuntimeId } : {}),
    },
  )

/** The queue's IPC channels, spread into the app's (agent-channels.ts). */
export const messageQueueChannels = {
  'agent:mexericaComputerWaitDraft': (_e: unknown, ...args: Parameters<typeof computerWaitDraft>) =>
    computerWaitDraft(...args),
  'agent:mexericaDismissComputerWaitDraft': (
    _e: unknown,
    ...args: Parameters<typeof dismissComputerWaitDraft>
  ) => dismissComputerWaitDraft(...args),
  'agent:mexericaPromoteQueuedMessage': (
    _e: unknown,
    ...args: Parameters<typeof promoteQueuedMessage>
  ) => promoteQueuedMessage(...args),
  'agent:mexericaQueueCapabilities': () => readQueueCapabilities(),
  'agent:mexericaReorderQueue': (_e: unknown, sessionId: string, ids: string[], teamId?: string) =>
    reorderQueue(sessionId, ids, teamId),
}
