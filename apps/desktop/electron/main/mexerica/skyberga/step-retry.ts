// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { pauseFor } from './step-evidence.ts'
import type { WorkStep } from './work-step.ts'
import type { ToolRefusal } from '../../skyberga/live/live-transport.ts'

const MAY_BE_LATE: ReadonlySet<ToolRefusal> = new Set([
  'target_changed',
  'not_found',
  'screen_unavailable',
  'person_busy',
  'live_paused',
  'failed',
])

export function openedOrigin(steps: readonly WorkStep[], index: number) {
  let before = index - 1

  while (steps[before]?.step?.action === 'type_text') before--

  const open = steps[before]?.direct

  return open?.action === 'open_url' ? new URL(open.url).origin : null
}

export function retryRefusal(steps: readonly WorkStep[], index: number, signal: AbortSignal) {
  const cold = steps[index]?.step?.action === 'type_text' && openedOrigin(steps, index) !== null
  let until = 0
  let tries = 1

  return async (reason: ToolRefusal, appears: () => Promise<boolean>) => {
    // On a page still coming up each try is refused fast, so there only the time counts.
    if (!MAY_BE_LATE.has(reason) || (!cold && tries >= 5)) return false
    until ||= performance.now() + (cold ? 25_000 : 6000)
    tries++
    await pauseFor(250, signal)

    return (
      !signal.aborted && performance.now() < until && (await appears()) && performance.now() < until
    )
  }
}
