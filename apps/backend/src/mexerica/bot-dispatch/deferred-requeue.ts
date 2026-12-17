export const BUSY_DEFERRED_REQUEUE_DELAY_MS = 5_000
export const DEFAULT_DEFERRED_REQUEUE_DELAY_MS = 15_000
const MAX_DEFERRED_REQUEUE_DELAY_MS = 60 * 60_000

/**
 * Thrown by `conversation-turn.ts` when `deferRequeue` is set and the target
 * session is busy or the runtime temporarily refuses the turn. Signals the
 * BullMQ worker to reschedule via `moveToDelayed` + `DelayedError` instead of
 * parking the prompt in the generic `pending-messages` / `queued-turn` queue
 * under the session owner's identity.
 */
export class TurnRequeueDeferredError extends Error {
  constructor(
    public readonly causeError: unknown,
    public readonly retryDelayMs: number,
  ) {
    super(causeError instanceof Error ? causeError.message : 'Turn deferred for worker retry')
    this.name = 'TurnRequeueDeferredError'
  }
}

export function computeDeferredRequeueDelayMs(usageUntil?: string): number {
  const resetMs = usageUntil ? Date.parse(usageUntil) - Date.now() : Number.NaN

  return Number.isFinite(resetMs) && resetMs > 0
    ? Math.min(Math.max(BUSY_DEFERRED_REQUEUE_DELAY_MS, resetMs), MAX_DEFERRED_REQUEUE_DELAY_MS)
    : DEFAULT_DEFERRED_REQUEUE_DELAY_MS
}

export function throwDeferredRefusal(error: unknown, usageUntil?: string): never {
  throw new TurnRequeueDeferredError(error, computeDeferredRequeueDelayMs(usageUntil))
}

export async function claimOrDeferTurn(
  claim: () => Promise<(() => void) | null>,
  run: () => Promise<string | undefined>,
): Promise<{ status: 'started'; run: Promise<string | undefined> }> {
  const release = await claim()

  if (!release) {
    throw new TurnRequeueDeferredError(
      new Error('Target session is busy'),
      BUSY_DEFERRED_REQUEUE_DELAY_MS,
    )
  }

  return { status: 'started', run: run().finally(release) }
}
