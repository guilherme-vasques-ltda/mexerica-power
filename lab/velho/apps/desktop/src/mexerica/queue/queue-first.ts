import { NO_QUEUE_CAPABILITIES } from './contract.ts'

import type { QueueCapabilities } from './contract.ts'

let current: QueueCapabilities = NO_QUEUE_CAPABILITIES

/** What the last read of the server's queue capabilities said. */
export function rememberQueueCapabilities(capabilities: QueueCapabilities): void {
  current = capabilities
}

/** For send routing, outside React: whether a send during a turn waits for it to end. */
export function queuesFirst(): boolean {
  return current.queueFirst
}

/** Outside React: whether the server takes a message this device kept once, files and all (MEP-725). */
export function takesOfflineSends(): boolean {
  return current.offlineSend === true
}

/** Outside React: whether the server holds sends for an offline computer (MEP-796, version 3). */
export function holdsComputerWaits(): boolean {
  return current.computerWait
}
