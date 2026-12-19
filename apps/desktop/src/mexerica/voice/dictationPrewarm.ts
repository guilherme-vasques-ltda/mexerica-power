// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { queryClient } from '../../lib/query/client'

import { voiceKey } from './use-voice'

/** Cooldown between automatic prewarm runs for the same user. */
export const PREWARM_COOLDOWN_MS = 30_000

const CAPABILITIES_STALE_MS = 5 * 60 * 1000
const KEYS_STALE_MS = 60 * 1000

const lastPrewarmByUser = new Map<string, number>()

/**
 * Warms dictation account metadata and TanStack Query voice caches when the user
 * shows intent to dictate (hover or focus on the microphone button).
 *
 * Privacy invariant: this function NEVER calls `navigator.mediaDevices.getUserMedia`
 * and never requests microphone permission.
 */
export function prewarmDictation(userId: string | undefined, now: number = Date.now()): void {
  const scopeKey = userId ?? '__anon__'
  const last = lastPrewarmByUser.get(scopeKey)

  if (last !== undefined && now - last < PREWARM_COOLDOWN_MS) return
  lastPrewarmByUser.set(scopeKey, now)

  if (typeof window === 'undefined' || !window.api) return

  window.api.mexericaDictationAccount?.().catch(() => {
    // Best-effort warmup; errors surface when a take actually starts.
  })

  if (!userId) return

  const baseKey = voiceKey(userId)

  void queryClient
    .prefetchQuery({
      queryKey: [...baseKey, 'capabilities'],
      queryFn: () => window.api.mexericaVoiceCapabilities(),
      staleTime: CAPABILITIES_STALE_MS,
    })
    .catch(() => {
      // Best-effort warmup only.
    })

  void queryClient
    .prefetchQuery({
      queryKey: [...baseKey, 'keys'],
      queryFn: () => window.api.mexericaVoiceKeys(),
      staleTime: KEYS_STALE_MS,
    })
    .catch(() => {
      // Best-effort warmup only.
    })
}

/** Clears prewarm cooldown state (used by unit tests). */
export function resetDictationPrewarm(): void {
  lastPrewarmByUser.clear()
}
