import { NO_QUEUE_CAPABILITIES, parseQueueCapabilities } from '../../src/mexerica/queue/contract.ts'
import { callJson, teamQuery } from '../agent/http.ts'

import type { QueueCapabilities } from '../../src/mexerica/queue/contract.ts'

const path = (sessionId: string, rest: string, teamId?: string) =>
  `/agent/conversations/${encodeURIComponent(sessionId)}/mexerica-queue/${rest}${teamQuery(teamId)}`

let known: QueueCapabilities = NO_QUEUE_CAPABILITIES

/** What the server announces; an old server, or any failure, turns everything off. */
export async function readQueueCapabilities(): Promise<QueueCapabilities> {
  try {
    known = parseQueueCapabilities(await callJson('GET', '/agent/mexerica-queue/capabilities'))
  } catch {
    known = NO_QUEUE_CAPABILITIES
  }

  return known
}

/** Puts this person's waiting messages in the order of `ids`; the server answers their new order. */
export function reorderQueue(sessionId: string, ids: string[], teamId?: string) {
  return callJson<{ ok: boolean; ids: string[] }>('POST', path(sessionId, 'order', teamId), {
    ids,
  })
}

/** The queue's IPC channels, spread into the app's (agent-channels.ts). */
export const messageQueueChannels = {
  'agent:mexericaQueueCapabilities': () => readQueueCapabilities(),
  'agent:mexericaReorderQueue': (_e: unknown, sessionId: string, ids: string[], teamId?: string) =>
    reorderQueue(sessionId, ids, teamId),
}
