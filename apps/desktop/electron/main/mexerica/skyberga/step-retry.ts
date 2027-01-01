// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isDraft } from './recipient.ts'
import { pauseFor } from './step-evidence.ts'
import { sameSurface } from './surface-policy.ts'
import { sameWindow } from './window-view.ts'
import type { StepReport } from './step-left.ts'
import type { Place, Shown } from './step-place.ts'
import { otherTab } from './step-tab.ts'
import { moves } from './work-step.ts'
import type { Sight, StepWindow } from './window-view.ts'
import type { WorkStep } from './work-step.ts'
import type { ToolRefusal } from '../../skyberga/live/live-transport.ts'
import type { SkybergaErrorCode } from '../../../../../../packages/skyberga/src/v1.3.ts'

/** What the panel says when the work stops for one of these. */
export const GAVE_UP: Partial<Record<NonNullable<StepReport['reason']>, SkybergaErrorCode>> = {
  target_changed: 'target_changed',
  not_found: 'target_not_found',
  failed: 'driver_error',
  screen_unavailable: 'target_changed',
  live_paused: 'comm_error',
}

/** The step the executor refused, and the window it was meant for. */
export type Refused = { step: WorkStep; window: StepWindow | undefined }

const plain = (text: string) => text.normalize('NFKC').toLowerCase().trim()

/** `GAVE_UP`, but a control that same window does not have is still told as not found. */
export function gaveUpWith(
  reason: NonNullable<StepReport['reason']>,
  refused: Refused | undefined,
  sight: Sight | null,
): SkybergaErrorCode | undefined {
  const wanted = plain(refused?.step.selector?.redactedLabel ?? '')
  const absent =
    reason === 'target_changed' &&
    wanted !== '' &&
    sight !== null &&
    !sight.screen.more &&
    (!refused?.window || sameSurface(sight.window, refused.window)) &&
    sight.screen.controls.every(({ label }) => !plain(label).includes(wanted))

  return absent ? 'target_not_found' : GAVE_UP[reason]
}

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

/**
 * Whether a step goes on after a connection was lost and came back, with nobody pausing it: the
 * same window, or the one just opened, and exactly one control that is the one meant.
 */
export function goesOnIn(
  { window, screen }: Sight,
  { selector }: WorkStep,
  before: WorkStep | undefined,
  place: Place | null,
) {
  const open = before?.direct
  const same = place
    ? sameSurface(window, place.window) && (!place.window.site || window.site === place.window.site)
    : open?.action === 'open_url'
      ? window.site === new URL(open.url).origin
      : (open?.action === 'open_app' || open?.action === 'switch_app') &&
        (screen.app === open.app || window.bundleId === open.app)
  const targets = screen.controls.filter(
    ({ role, label }) => role === selector?.role && label === (selector.redactedLabel ?? ''),
  )

  return same && targets.length === 1
}

/**
 * The reading after a step, for what comes next: it holds only for the same window and tab and,
 * with \`around\`, the same content around the fields. False when nothing could be read.
 */
export function readingAfter(
  place: Shown,
  step: WorkStep,
  {
    read,
    around,
    drafted,
  }: { read: () => Promise<Sight | null>; around?: string | null; drafted: () => void },
) {
  return async () => {
    const sight = await read()

    // Moved while it was being written: nothing after it belongs to what is open now.
    if (
      sight &&
      sameSurface(sight.window, place.window) &&
      !otherTab(place.tab, sight.tab) &&
      (around === undefined || sight.around === around)
    ) {
      place.content = sight.content
      if (isDraft(step) && !sight.page) {
        place.window = sight.window
        place.draft = sight.draft?.(step) ?? null
        drafted()
      }
    }

    return Boolean(sight)
  }
}

/** A conversation just asked for, or a window still being drawn, may take this long to be read. */
const OPENS_MS = 3000

/** Reads again while the window cannot be read, or does not show yet what it should. */
export const reader =
  (look: () => Promise<Sight | null>, wait: () => Promise<boolean>) =>
  async (ready: (sight: Sight) => boolean = () => true) => {
    const until = performance.now() + OPENS_MS
    let sight = await look()

    while (!(sight && ready(sight)) && performance.now() < until && (await wait()))
      sight = await look()

    return sight
  }

/**
 * Whether this window is what the step before brought up: a page that went on to the next one, or
 * another window of the same app. What goes out only follows inside the same page's site.
 */
export function followed(
  before: WorkStep | undefined,
  front: StepWindow,
  from: StepWindow,
  { form, feeds }: { form: boolean; feeds: boolean },
) {
  if (!before || !moves(before) || front.appPid !== from.appPid) return false
  if (!feeds) return true

  return form && sameWindow(front, from) && !!from.site && front.site === from.site
}

export async function settledPage(
  first: Sight,
  read: (ready: (sight: Sight) => boolean) => Promise<Sight | null>,
): Promise<Sight | 'unreadable' | 'changed'> {
  let previous = first.content
  let stable = false
  const settled = await read((seen) => {
    stable = seen.content === previous
    previous = seen.content

    return stable
  })

  if (!settled || !stable) return 'unreadable'
  if (!sameSurface(first.window, settled.window) || !settled.pageContent) return 'changed'

  return settled
}

export function safariForm({ window, pageContent, around, tabs = '', screen }: Sight) {
  return window.bundleId === 'com.apple.Safari' && window.site && pageContent && !screen.more
    ? `${pageContent}:${around}:${tabs}`
    : null
}

/**
 * A window that moved only around the page, read again: a page retried after a refusal, or, for a
 * step that sends nothing, the page the Bot was shown in this same tab, while nothing was written.
 * A long page is never read to its end here, so only the names of Safari's own buttons may differ
 * on it, and only until the first text: what follows is compared between whole readings.
 */
export async function refreshedForm(
  retried: string | false | null,
  sight: Sight,
  look: () => Promise<Sight | null>,
  { step, ends }: WorkStep,
  place: Shown,
) {
  const shownTab = !!sight.tab && sight.tab === place.tab
  const unwritten = step && !ends && shownTab && sight.window.site === place.window.site
  const long =
    !retried &&
    !!unwritten &&
    step.action === 'type_text' &&
    !!sight.unnamedButtons &&
    sight.unnamedButtons === place.form
  const expected = retried || (unwritten && place.form)

  if (!long && (!expected || safariForm(sight) !== expected)) return null
  const next = await look()

  return next?.content === sight.content &&
    sameSurface(next.window, sight.window) &&
    next.window.site === sight.window.site &&
    !otherTab(sight.tab, next.tab) &&
    (!!retried || next.tab === sight.tab) &&
    (long || safariForm(next) === expected)
    ? next
    : null
}

async function fieldRefusal(
  reason: ToolRefusal,
  step: WorkStep,
  place: Place | null,
  look: () => Promise<Sight | null>,
): Promise<ToolRefusal> {
  if (
    reason !== 'target_changed' ||
    step.step?.action !== 'type_text' ||
    !step.selector?.redactedLabel ||
    !place?.window.site ||
    !place.content
  )
    return reason
  const sight = await look()

  if (!sight?.page || sight.content !== place.content || sight.screen.more) return reason
  const { role, redactedLabel } = step.selector
  const names = sight.screen.controls.filter((control) => control.role === role)

  return names.some(({ label }) => plain(label)) &&
    names.every(({ label }) => !plain(label).includes(plain(redactedLabel)))
    ? 'not_found'
    : reason
}

/** How long a screen that does not change is given to show a control, or to let go of it. */
const STILL_MS = 1500
const STEADY: ReadonlySet<ToolRefusal> = new Set(['target_changed', 'not_found'])

type Check = {
  place: Place | null
  look: () => Promise<Sight | null>
  appears: (step: WorkStep) => Promise<boolean>
}

export function refusalCheck(
  steps: readonly WorkStep[],
  index: number,
  signal: AbortSignal,
  shown: Place | null,
) {
  const step = steps[index]!
  const cold = step.step?.action === 'type_text' && openedOrigin(steps, index) !== null
  let until = 0
  let tries = 1
  let still: { content: string; since: number } | null = null
  /** Whether nothing moved on the screen for a while: what is not there now is not on its way. */
  const settled = async (look: Check['look']) => {
    const content = (await look())?.content

    if (!content) still = null
    else if (still?.content !== content) still = { content, since: performance.now() }

    return !!still && performance.now() - still.since >= STILL_MS
  }
  /** Until the step's control shows, or the screen it is not on has settled. */
  const comes = async ({ look, appears }: Check) => {
    const shows = appears(step)

    for (;;) {
      if (await settled(look)) return false
      const shown = await Promise.race([shows, pauseFor(250, signal).then(() => null)])

      if (shown !== null) return shown
      if (signal.aborted || performance.now() >= until) return false
    }
  }

  return async (reason: ToolRefusal, check: Check) => {
    const { place, look, appears } = check
    if (!MAY_BE_LATE.has(reason) || (step.ends && reason === 'person_busy')) return reason
    const failure = () => fieldRefusal(reason, step, place, look)

    if (
      index === 0 &&
      shown?.content &&
      shown.content === place?.content &&
      reason === 'target_changed' &&
      (await failure()) === 'not_found'
    )
      return 'not_found'
    // On a page still coming up each try is refused fast, so there only the time counts.
    if (!cold && tries >= 5) return failure()
    until ||= performance.now() + (cold ? 25_000 : 6000)
    tries++
    await pauseFor(250, signal)

    if (
      !signal.aborted &&
      performance.now() < until &&
      (await (cold || !STEADY.has(reason) ? appears(step) : comes(check))) &&
      performance.now() < until
    )
      return null

    return failure()
  }
}
