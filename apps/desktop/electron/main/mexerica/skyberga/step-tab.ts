// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Which tab of a browser the steps are in. The helper numbers the page's element and its address
// apart, and only the numbers leave it: `started/helper:element:address`.
import type { SkybergaSessionController } from './session-controller.ts'
import type { StepBinding } from './step-draft.ts'
import type { WorkReport } from './step-left.ts'
import type { SkybergaStepWork } from './step-work.ts'
import type { Sight } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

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

type Tabbed = { tab?: string; exact?: boolean }
/** A place, with what goes along with its step. */
export type InTab<P> = P & { binding?: StepBinding }

/**
 * Runs a step held to the tab of its place or, when none is known there, to the first one it sees.
 * That one comes back with the result, for the steps that only fill after it. `another`: a reading
 * showed a tab other than the one of the place, which a later reading that cannot be compared does
 * not undo. The first one seen is no such proof: its page may still have been arriving.
 */
export async function inTab<P extends Tabbed & { content: string | null }, R>(
  place: P | null,
  act: (place: InTab<P> | null) => Promise<R>,
): Promise<R & { tab?: string; another?: true }> {
  let tab = place?.tab
  const seen: { another?: true } = {}
  const moved = (now: string | undefined) => {
    if (otherTab(tab, now, place?.exact)) {
      if (place?.tab) seen.another = true

      return true
    }
    tab ??= now

    return false
  }
  const binding = { ...(place?.content && { place: place.content }), moved }
  const result = await act(place && { ...place, binding })

  return { ...result, ...seen, ...(tab && { tab }) }
}

/** A step that only fills is held to its tab as it acts. Once refused, it looks before trying again. */
export async function stillInTab(place: Tabbed | null, look: () => Promise<Tabbed | null>) {
  return place?.tab && otherTab(place.tab, (await look())?.tab) ? 'changed' : 'here'
}

/**
 * The tab the next call goes on from, after a step went out: the one that was typed in. A scroll
 * asks about no tab, so it keeps the one held. After anything else it is the one in front.
 */
export function heldTab({ step, direct }: WorkStep, at?: string, held?: string) {
  if (step?.action === 'type_text') return at

  return direct?.action === 'window_scroll' ? held : undefined
}

/**
 * What the steps leave on screen, for the next call to go on from: in the tab typed in and not yet
 * acted on, when another is in front. With none, what is in front is what was shown. After
 * `target_changed` the Agent knows to look again, so the next call goes on from there.
 */
export function shownAfter(
  { window, content, tab }: Sight,
  { turnId, held, report }: { turnId: string; held?: string; report: Pick<WorkReport, 'steps'> },
  form: string | null,
) {
  const told = report.steps.at(-1)?.reason === 'target_changed'
  const kept = !told && otherTab(held, tab) ? held : tab

  const place = { window, content, form, tab: kept, exact: !told }

  return { turnId, held: held && kept, place }
}

/** The next request of a turn may come this much later and still be told it is in the same tab. */
export const TAB_KEPT_MS = 120_000

/**
 * `steps`, with the helper that numbers tabs kept alive from one request to the next and through a
 * pause: until the person stops them, the end of the session, or two minutes with nothing new.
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
      keep(false)
      steps.drop(stop)
    },
  }
}
