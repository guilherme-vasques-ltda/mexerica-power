// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// How long the helper that numbers tabs stays alive between two requests.
import type { SkybergaSessionController } from './session-controller.ts'
import type { SkybergaStepWork } from './step-work.ts'

/** The next request of a turn may come this much later and still be told it is in the same tab. */
export const TAB_KEPT_MS = 120_000

/**
 * `steps`, with the helper that numbers tabs kept alive from one request to the next and through a
 * pause: until the person stops them, the end of the session, or two minutes with nothing new.
 */
export function keepTabs<
  T extends Pick<SkybergaStepWork, 'subscribe'> & {
    drop: (stop?: Parameters<SkybergaStepWork['drop']>[0]) => unknown
  },
>(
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

  steps.subscribe(({ status }) => {
    // A pause neither lets the helper go nor gives it more time: the two minutes go on.
    if (status !== 'paused') keep(status !== 'stopped')
  })
  sessions.subscribe(({ state }) => {
    if (state === 'stopped') keep(false)
  })

  return {
    ...steps,
    drop(stop: Parameters<T['drop']>[0]) {
      // A new message that cuts no work leaves the tabs numbered as they are. A stop lets go.
      const cut = steps.drop(stop)

      if (cut || stop?.turnId !== undefined) keep(false)
    },
  }
}
