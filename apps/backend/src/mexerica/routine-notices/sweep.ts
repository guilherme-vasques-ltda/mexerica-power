import { logEvent } from '@/lib/observability'

import { drainRoutineNotices } from './delivery'
import { routineEmailAvailable } from './availability'
import { setupRoutineNotices } from './store'

export function startRoutineNoticeSweep() {
  if (!routineEmailAvailable()) return undefined
  let indexed = false
  let pending: Promise<unknown> | undefined
  const sweep = () => {
    if (pending) return
    pending = (async () => {
      if (!indexed) {
        await setupRoutineNotices()
        indexed = true
      }
      await drainRoutineNotices()
    })()
      .catch(() => {
        logEvent('warn', 'routine_notice.sweep_failed', { result: 'failed' })
      })
      .finally(() => {
        pending = undefined
      })
  }
  const timer = setInterval(sweep, 60_000)

  timer.unref()
  sweep()

  return async () => {
    clearInterval(timer)
    await pending
  }
}
