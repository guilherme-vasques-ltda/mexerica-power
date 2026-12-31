import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { logError } from '@/lib/observability'
import { redisEnabled } from '@/lib/redis'

const CHANNEL = 'atlas:voice:end-calls'

/**
 * The live voice calls of this process by person, so withdrawing the AI sharing consent or asking
 * to delete the account ends them at once, not at the call's next periodic check. The other servers
 * hear of it too; one that does not still ends them at that check.
 */
const calls = new Map<string, Set<() => void>>()

/** Keeps `end` for this person's call until the returned release. */
export function holdLiveCall(userId: string, end: () => void): () => void {
  const mine = calls.get(userId) ?? new Set<() => void>()

  hearOthers()
  mine.add(end)
  calls.set(userId, mine)

  return () => {
    mine.delete(end)
    if (mine.size === 0 && calls.get(userId) === mine) calls.delete(userId)
  }
}

/** How many live calls this process holds. */
export const liveCallCount = () => [...calls.values()].reduce((sum, mine) => sum + mine.size, 0)

let hearing = false

function hearOthers() {
  if (hearing || !redisEnabled()) return
  hearing = true
  tunnelBus()
    .subscribe(CHANNEL, endHere)
    .catch((error: unknown) => {
      hearing = false
      logError('mexerica.voice.end_calls_unheard', error)
    })
}

/** Ends every live call of this person right now, on every server. */
export function endLiveCallsOf(userId: string) {
  endHere(userId)
  if (!redisEnabled()) return
  tunnelBus()
    .publish(CHANNEL, userId)
    .catch((error: unknown) => logError('mexerica.voice.end_calls_untold', error))
}

function endHere(userId: string) {
  const mine = calls.get(userId)

  if (!mine) return
  calls.delete(userId)
  for (const end of mine) end()
}
