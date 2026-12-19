export const BUSY_DEFERRED_REQUEUE_DELAY_MS = 5_000
export const DEFAULT_DEFERRED_REQUEUE_DELAY_MS = 15_000
const MAX_DEFERRED_REQUEUE_DELAY_MS = 60 * 60_000

/**
 * Thrown by `conversation-turn.ts` when `deferRequeue` is set and the target
 * session is busy or the runtime temporarily refuses the turn. Signals the
 * BullMQ worker (or synchronous webhook caller) to defer/retry via HTTP 503
 * instead of parking the prompt in `pending-messages` / `queued-turn` under
 * the session owner's identity.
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

/**
 * Thrown by synchronous no-Redis bot-dispatch when revalidation under the
 * exclusive session run lock detects that external or internal authorization
 * was revoked before turn execution began.
 */
export class BotDispatchAuthorizationRevokedError extends Error {
  constructor(message = 'Bot dispatch authorization revoked under session lock') {
    super(message)
    this.name = 'BotDispatchAuthorizationRevokedError'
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
  beforeRun?: () => Promise<void>,
): Promise<{ status: 'started'; run: Promise<string | undefined> }> {
  const release = await claim()

  if (!release) {
    throw new TurnRequeueDeferredError(
      new Error('Target session is busy'),
      BUSY_DEFERRED_REQUEUE_DELAY_MS,
    )
  }

  const execute = async (): Promise<string | undefined> => {
    try {
      if (beforeRun) await beforeRun()

      return await run()
    } finally {
      release()
    }
  }

  return { status: 'started', run: execute() }
}
