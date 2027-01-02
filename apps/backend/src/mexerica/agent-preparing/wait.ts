// MEP-2914: a computer's Hermes downloads its dependencies the first time it runs. A turn that
// arrives meanwhile waits for it here, with its message, instead of reaching an agent that
// would fail.
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { reportedLocalAgent } from '@/lib/claude-code-preview/local-runtime-catalog'
import { AppError } from '@/lib/errors'
import { presenceOf } from '@/mexerica/calm-shutdown/moving'
import { localizedErrorMessage, resolveLanguage } from '@/mexerica/error-copy'

const POLL_MS = 1_000
const LIMIT_MS = 30 * 60_000
// Word for word the English of error-copy.json, which is how the other languages are found.
const MESSAGE =
  'Hermes could not finish setting up on that computer. Check its internet connection and free disk space, restart Mexerica there, then send your message again.'

type Endpoint = { runtimeId?: string; local?: { userId: string; deviceId: string } }

const failed = (locale: string | undefined) =>
  new AppError(
    409,
    'runtime_preparation_failed',
    localizedErrorMessage(
      'runtime_preparation_failed',
      MESSAGE,
      resolveLanguage({ atlasLocale: locale }),
    ),
  )

/**
 * Returns once the turn's agent is ready, calling `onWaiting` if it has to wait. Also returns
 * when the turn is stopped or the computer goes away, which the turn handles as usual.
 */
export async function awaitPreparedAgent(
  endpoint: Endpoint,
  turn: { signal: AbortSignal; locale?: string; onWaiting: () => void },
  deps: { getPresence: typeof presenceOf; pollMs?: number; limitMs?: number } = {
    getPresence: presenceOf,
  },
): Promise<void> {
  if (!endpoint.local || !endpoint.runtimeId) return
  const ref = parseLocalRuntimeId(endpoint.runtimeId)

  if (!ref) return
  const deadline = Date.now() + (deps.limitMs ?? LIMIT_MS)
  let waiting = false

  while (!turn.signal.aborted) {
    const presence = await deps.getPresence(endpoint.local.userId, endpoint.local.deviceId, true)
    const preparation = reportedLocalAgent(presence?.status, ref)?.cli.preparation

    if (!preparation) return
    if (preparation === 'failed' || Date.now() >= deadline) throw failed(turn.locale)
    if (!waiting) turn.onWaiting()
    waiting = true
    await new Promise((resolve) => setTimeout(resolve, deps.pollMs ?? POLL_MS))
  }
}
