// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Which tab of a browser the steps are in. The helper numbers the page's element and its address
// apart, and only the numbers leave it: `started/helper:element:address`.
import type { SkybergaSessionController } from './session-controller.ts'
import type { SkybergaStepWork } from './step-work.ts'

/**
 * Another tab, and with `exact` also another address in the same one, told by the one helper that
 * saw both. Numbers from two helpers, or from a browser opened again, cannot be compared: they say
 * nothing, as a missing one. A page changes its own address as it is filled, so `exact` is only
 * for what was shown, while nothing was done on it.
 */
export function otherTab(shown: string | undefined, now: string | undefined, exact = false) {
  if (!shown || !now) return false
  const read = (tab: string) => {
    const parts = tab.split(':')
    const address = parts.pop()
    const element = parts.pop()

    return { helper: parts.join(':'), element, address }
  }
  const before = read(shown)
  const after = read(now)

  return (
    before.helper === after.helper &&
    (before.element !== after.element || (exact && before.address !== after.address))
  )
}

/** The tab a look at the front window saw: `started/helper:element:address`. */
export const tabOf = (seen: { startTime?: string; stepTab?: string } | null | undefined) =>
  seen?.stepTab && seen.startTime ? `${seen.startTime}/${seen.stepTab}` : undefined

/** What goes along with a key or a click, to ask again about the tab right before it. */
export type TabWatch = { moved?: (tab: string | undefined) => boolean }

/** Whether a reading's tab is another than the one a place was taken in. */
export const movedFrom =
  ({ tab, exact }: { tab?: string; exact?: boolean }) =>
  (now: string | undefined) =>
    otherTab(tab, now, exact)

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
