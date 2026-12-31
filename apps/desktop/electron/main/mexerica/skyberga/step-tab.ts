// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Which tab of a browser the steps are in. The helper gives a number that changes with the page's
// element or address, and only the number leaves it: `started/helper:number`.
import type { SkybergaSessionController } from './session-controller.ts'
import type { SkybergaStepWork } from './step-work.ts'

/**
 * Another tab, address or load, told by the one helper that saw both. Numbers from two helpers, or
 * from a browser opened again, cannot be compared: they say nothing, as a missing one.
 */
export function otherTab(shown: string | undefined, now: string | undefined) {
  const helper = (tab: string) => tab.slice(0, tab.lastIndexOf(':'))

  return !!shown && !!now && shown !== now && helper(shown) === helper(now)
}

/** The next request of a turn may come this much later and still be told it is in the same tab. */
export const TAB_KEPT_MS = 120_000

/**
 * `steps`, with the helper that numbers tabs kept alive from one request to the next: until a
 * pause, the person stopping them, the end of the session, or two minutes with nothing new.
 */
export function keepTabs<T extends Pick<SkybergaStepWork, 'subscribe' | 'drop'>>(
  steps: T,
  sessions: Pick<SkybergaSessionController, 'subscribe'>,
  hold: (on: boolean, by: 'steps') => void,
  platform = process.platform,
): T {
  let timer: ReturnType<typeof setTimeout> | undefined
  const keep = (on: boolean) => {
    // Only the Mac helper numbers tabs.
    if (platform !== 'darwin') return
    clearTimeout(timer)
    hold(on, 'steps')
    if (!on) return
    timer = setTimeout(() => hold(false, 'steps'), TAB_KEPT_MS)
    timer.unref?.()
  }

  steps.subscribe(({ status }) => keep(status !== 'paused' && status !== 'stopped'))
  sessions.subscribe(({ state }) => {
    if (state === 'paused_human' || state === 'stopped') keep(false)
  })

  return {
    ...steps,
    drop(stop: Parameters<T['drop']>[0]) {
      keep(false)
      steps.drop(stop)
    },
  }
}
