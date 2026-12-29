import { isSkillsStoreConfigured, syncScope } from '@/lib/agent/skill-store/sync'
import { logEvent } from '@/lib/observability'

/** One storage budget across parallel scopes. A late refresh still warms the next turn.
 * Only successful scopes may use legacy packages without a recorded digest. */
export async function refreshSkills(scopes: string[], waitMs = 3000): Promise<Set<string>> {
  if (!isSkillsStoreConfigured()) return new Set()
  const pending = new Set(scopes)
  const started = performance.now()
  const refresh = Promise.allSettled(
    scopes.map(async (scope) => {
      await syncScope(scope)
      pending.delete(scope)
    }),
  )
  const deadline = Promise.withResolvers<void>()
  const timer = setTimeout(() => deadline.resolve(), waitMs)

  try {
    await Promise.race([refresh, deadline.promise])
    if (pending.size)
      logEvent('warn', 'skills.refresh.incomplete', {
        scopes_unavailable: pending.size,
        elapsed_ms: Math.round(performance.now() - started),
      })

    return new Set(pending)
  } finally {
    clearTimeout(timer)
  }
}
