// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The numbers on screen: shown, paged, redone when the window changes and gone after one choice.
import { badges, chosenBadge } from './place.ts'
import { layout, numbered, PAGE, stamp } from './targets.ts'

import type { BarNumbers } from '../../../../../../../packages/skyberga/src/bar.ts'
import type { AxSnapshot } from '../ax-resolver.ts'
import type { QuickRunError } from '../quick-runner-types.ts'
import type { Badge } from './place.ts'
import type { Numbered } from './targets.ts'

export type Reading = { snapshot: AxSnapshot; window: { appPid: number; windowId: number } }
export type NumberDeps = {
  /** The whole front window, or null when it may not or cannot be read. */
  read: () => Promise<Reading | 'protected' | null>
  draw: (badges: readonly Badge[]) => void
  press: (reading: Reading, identity: string, said: string) => Promise<QuickRunError | null>
  /** Esc once takes the numbers away; the call returned gives the key back. */
  onEscape: (leave: () => void) => () => void
  /** A question about the one chosen is up. */
  asking: () => boolean
  /** The session is over or paused. */
  stopped: () => boolean
  /** Waits for a lost connection to come back. False when it did not. */
  back?: () => Promise<boolean>
  changed: () => void
  every?: number
  idleMs?: number
}

type Shown = { reading: Reading; list: Numbered[]; layout: string; from: number }

/** What a number stood for, to tell whether it still does. */
const meant = ({ reading, list }: Shown, number: number) => {
  const one = list[number - 1]

  return one ? stamp(reading.snapshot, one.identity) : null
}
/** A number said this soon after new ones came may be the one seen before. */
const JUST_CHANGED_MS = 2500
const CHOSEN_MS = 600

export function createNumbers(deps: NumberDeps) {
  const { every = 400, idleMs = 120_000 } = deps
  let shown: Shown | null = null
  let bar: BarNumbers | null = null
  let epoch = 0
  let moving: string | null = null
  /** The numbers the window had before it changed, and when the new ones came. */
  let before: { shown: Shown; at: number } | null = null
  let lost = 0
  let since = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let release: (() => void) | undefined

  const say = (next: BarNumbers | null) => {
    bar = next
    deps.changed()
  }
  const page = ({ list, from }: Shown) => list.slice(from, from + PAGE)
  const view = (now: Shown, state: 'showing' | 'renewed', said?: string): BarNumbers => ({
    state,
    from: now.from + 1,
    to: Math.min(now.from + PAGE, now.list.length),
    total: now.list.length,
    ...(said && { said }),
  })
  const draw = (now: Shown) =>
    deps.draw(badges(page(now), now.from + 1, now.reading.snapshot.windowFrame))

  function end(next: BarNumbers | null = null) {
    epoch++
    clearTimeout(timer)
    release?.()
    release = undefined
    shown = null
    moving = null
    before = null
    deps.draw([])
    say(next)
  }

  const taken = (reading: Reading, from = 0): Shown => {
    const list = numbered(reading.snapshot)

    return {
      reading,
      list,
      layout: layout(reading.snapshot, list),
      from: from < list.length ? from : 0,
    }
  }

  function watch(mine: number) {
    clearTimeout(timer)
    timer = setTimeout(() => void look(mine), every)
    timer.unref?.()
  }

  async function look(mine: number) {
    if (mine !== epoch || !shown) return
    if (deps.stopped() || Date.now() - since > idleMs) return end()
    const read = await deps.read()

    if (mine !== epoch || !shown) return
    const reading = read === 'protected' ? null : read
    const next = reading && taken(reading, shown.from)

    if (next && moving === null && next.layout === shown.layout) {
      shown = next
      lost = 0

      return watch(mine)
    }
    // Gone at once, and drawn again only when two readings in a row agree.
    if (next && next.layout === moving) {
      shown = next
      moving = null
      if (before) before.at = Date.now()
      draw(next)
      say(view(next, 'renewed'))
    } else {
      console.log(`[numbers] moved ${next ? JSON.stringify(next.reading.snapshot.nodes.filter((n) => n.frame).map((n) => [n.role, n.label ?? n.title, n.frame!.x, n.frame!.y]).filter((n) => !shown!.reading.snapshot.nodes.some((o) => o.frame && o.role === n[0] && (o.label ?? o.title) === n[1] && o.frame.x === n[2] && o.frame.y === n[3]))).slice(0, 600) : 'no reading'}`)
      if (moving === null) {
        before = { shown, at: 0 }
        deps.draw([])
        say({ state: 'changed' })
      }
      moving = next?.layout ?? ''
      if (!next && ++lost > 12) return end()
    }
    watch(mine)
  }

  async function show(said?: string): Promise<QuickRunError | null> {
    end()
    const mine = epoch

    // Kept, and done as soon as the app is connected again.
    if (deps.back && !(await deps.back())) {
      if (mine === epoch) say({ state: 'lost' })

      return null
    }
    if (mine !== epoch) return null
    let reading = await deps.read()

    // The first reading of a session may come while the driver is still starting.
    if (!reading && mine === epoch) reading = await deps.read()
    if (mine !== epoch) return null
    if (reading === 'protected') return 'quick_protected_app'
    const next = reading && taken(reading)

    if (!next?.list.length) return 'quick_point_first'
    shown = next
    lost = 0
    since = Date.now()
    draw(next)
    release = deps.onEscape(() => end())
    say(view(next, 'showing', said))
    watch(mine)

    return null
  }

  function turn(by: 1 | -1, said?: string) {
    if (!shown || moving !== null) return
    const from = shown.from + by * PAGE

    if (from < 0 || from >= shown.list.length) return
    shown = { ...shown, from }
    before = null
    since = Date.now()
    draw(shown)
    say(view(shown, 'showing', said))
  }

  async function choose(number: number, said: string): Promise<QuickRunError | null> {
    const now = shown

    // While the window moves no number is on screen, so none can be chosen.
    if (!now || moving !== null) return null
    const one = number > now.from && number <= now.from + PAGE ? now.list[number - 1] : undefined

    since = Date.now()
    if (!one) {
      say({ ...view(now, 'showing', said), state: 'missing', asked: number })

      return null
    }
    const old = before && Date.now() - before.at < JUST_CHANGED_MS ? before.shown : null

    if (old && meant(old, number) !== meant(now, number)) {
      before = null
      say(view(now, 'renewed', said))

      return null
    }
    const badge = badges(page(now), now.from + 1, now.reading.snapshot.windowFrame)[
      number - now.from - 1
    ]

    epoch++
    clearTimeout(timer)
    release?.()
    release = undefined
    shown = null
    deps.draw(badge ? [chosenBadge(badge, one.box)] : [])
    const label = one.target.target.semantic.redactedLabel
    const about = { asked: number, ...(label && { label }), said }
    const mine = epoch

    say({ state: 'clicking', ...about })
    const at = Date.now()
    // It goes once the click is on its way; while a question is up it stays to show which one.
    const tidy = setInterval(() => {
      if (mine !== epoch || (Date.now() - at >= CHOSEN_MS && !deps.asking())) {
        clearInterval(tidy)
        if (mine === epoch) deps.draw([])
      }
    }, 100)
    const error = await deps
      .press(now.reading, one.identity, said)
      .finally(() => clearInterval(tidy))

    // Other numbers may have been asked for while a question about this one was up.
    if (mine !== epoch) return error
    deps.draw([])
    say(error ? null : { state: 'clicked', ...about })

    return error
  }

  return {
    current: () => bar,
    showing: () => shown !== null,
    show,
    next: (said?: string) => turn(1, said),
    previous: (said?: string) => turn(-1, said),
    choose,
    hide: () => end(),
  }
}
