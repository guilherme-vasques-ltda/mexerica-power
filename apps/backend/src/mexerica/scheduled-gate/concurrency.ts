// Shared in-process concurrency semaphore for scheduled gate runs (MEP-1207).
// Fails closed immediately when the limit is reached — never queues unbounded work.

const HARD_MAX_CONCURRENT = 16
let activeCount = 0

export function resolveMaxConcurrent(requested?: number): number {
  if (typeof requested !== 'number' || !Number.isInteger(requested) || requested < 1) {
    return 4
  }

  return Math.min(requested, HARD_MAX_CONCURRENT)
}

export function tryAcquireGateSlot(maxConcurrent: number): boolean {
  const limit = resolveMaxConcurrent(maxConcurrent)

  if (activeCount >= limit) return false
  activeCount += 1

  return true
}

export function releaseGateSlot(): void {
  activeCount = Math.max(0, activeCount - 1)
}

export function getActiveGateCount(): number {
  return activeCount
}
