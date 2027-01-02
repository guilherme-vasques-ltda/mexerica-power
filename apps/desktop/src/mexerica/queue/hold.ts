/** What the whole queue waits for: the agent's usage to reset, or free memory on its computer. */
export type QueueHold = { until?: string; memory?: true }

/** The hold the server reports with the queue, if any. */
export const queueHoldOf = (read: {
  held?: { until?: string }
  memoryHeld?: true
}): QueueHold | undefined => read.held ?? (read.memoryHeld ? { memory: true } : undefined)
