import { NO_QUEUE_CAPABILITIES, parseQueueCapabilities } from '../../src/mexerica/queue/contract.ts'
import { callJson } from '../agent/http.ts'

import type { QueueCapabilities } from '../../src/mexerica/queue/contract.ts'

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

/** The queue's IPC channels, spread into the app's (channels-app.ts). */
export const messageQueueChannels = {
  'agent:mexericaQueueCapabilities': () => readQueueCapabilities(),
}
