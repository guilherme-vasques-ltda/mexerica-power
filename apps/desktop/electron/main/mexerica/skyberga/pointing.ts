// Pointing at something on the screen, from the held keys or from the Point button of the bar. It
// always ends with the item taken or with the reason it was not, and a way out of that reason.
import { existsSync, writeFileSync } from 'node:fs'

import type { PointHelp, PointProblem } from '../../../../../../packages/skyberga/src/bar.ts'
import type { MacPermission, MacPermissions } from '../../mac-permissions.ts'
import type { InputGuardOptions } from './input-guard.ts'
import { matchesPointWindow } from './pointing-wire.ts'
import type { PointAim } from './pointing-wire.ts'
import type { SkybergaSessionController } from './session-controller.ts'
import type { Sample } from './surface-look.ts'

type Guard = {
  aim: () => Promise<boolean>
  recover: () => Promise<boolean>
  health: () => { secureInput: boolean; tapActive: boolean }
}
type Options = {
  controller: Pick<
    SkybergaSessionController,
    'beginPointing' | 'leavePointing' | 'capturePointing' | 'setPointDragRegion' | 'grant'
  >
  state: () => string | undefined
  guard: () => Guard | undefined
  /** What macOS already allows, and its own screen to allow it. */
  permissions: () => Promise<MacPermissions>
  ask: (permission: MacPermission) => void
  surface: () => Pick<Sample, 'windowFrame'> | null
  /** The window in front, looked at without holding the process. */
  look: (signal: AbortSignal) => Promise<Sample | null>
  /** Gets the capture helper ready while the person aims. */
  ready: () => void
  own: () => boolean
  /** Whether the window in front may be looked at. */
  allowed: () => boolean
  /** The file that says the example was already shown. */
  seen: string
  /** The gesture worked once more. */
  learned?: () => void
  changed: () => void
}

/** The window the person clicked may still be coming to the front. */
const FRONT_MS = 1_000
/** The button waits this long for a click, so a forgotten one does not take a later click. */
const AIM_MS = 30_000
const WATCH_MS = 1_500
/** The area dragged over is drawn again this often while the pointer rests or the crop is made. */
const REDRAW_MS = 300
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export function createPointing(options: Options) {
  const { controller, guard, state, changed } = options
  let problem: PointProblem | null = null
  let lesson = false
  let aiming: ReturnType<typeof setTimeout> | undefined
  let watching: ReturnType<typeof setInterval> | undefined
  let dragging: ReturnType<typeof setInterval> | undefined
  let area: PointAim | undefined
  let seen: Sample | null = null
  let looking: number | undefined

  const look = () => options.look(AbortSignal.timeout(FRONT_MS)).catch(() => null)

  /** Draws at once over the window last seen. Only the crop needs a window looked at right then. */
  function draw() {
    const grant = controller.grant()

    if (state() !== 'pointing') undraw()
    else if (grant && area && 'width' in area) {
      const { x, y, width, height } = area

      if (seen && matchesPointWindow(area, seen))
        controller.setPointDragRegion(grant, { x, y, width, height }, seen)
      else controller.setPointDragRegion(grant, null)
    }
  }

  function undraw() {
    clearInterval(dragging)
    dragging = undefined
    area = undefined
    seen = null
  }

  async function glance() {
    const generation = controller.grant()?.generation

    if (generation === undefined || looking === generation) return
    looking = generation
    const now = await look()

    if (looking === generation) looking = undefined
    if (state() !== 'pointing' || controller.grant()?.generation !== generation) return
    seen = now
    draw()
  }

  function drag(aim: PointAim) {
    area = aim
    draw()
    dragging ??= setInterval(() => {
      draw()
      void glance()
    }, REDRAW_MS)
    dragging.unref()
  }

  function say(next: PointProblem | null) {
    clearTimeout(aiming)
    if (next === problem) return
    problem = next
    changed()
  }

  async function missing(): Promise<MacPermission | null> {
    const granted = await options.permissions()

    if (!granted) return null

    return !granted.accessibility ? 'accessibility' : !granted.screen ? 'screen' : null
  }

  async function why(): Promise<PointProblem> {
    const absent = await missing()

    if (absent) return absent
    if (guard()?.health().secureInput) return 'password'
    if (options.own()) return 'own_app'

    return options.surface() && !options.allowed() ? 'protected' : 'failed'
  }

  async function fail() {
    const generation = controller.grant()?.generation
    const reason = await why()

    if (state() !== 'pointing' || controller.grant()?.generation !== generation) return
    controller.leavePointing()
    say(reason)
  }

  function begin(): boolean {
    controller.beginPointing()
    if (state() === 'pointing') {
      undraw()
      say(null)
      options.ready()
      void glance()

      return true
    }
    void why().then(say)

    return false
  }

  /** The pressed window, or else the one under what was picked, or in front when time is over. */
  async function front(aim: PointAim, generation: number | undefined) {
    const x = 'width' in aim ? aim.x + aim.width / 2 : aim.x
    const y = 'width' in aim ? aim.y + aim.height / 2 : aim.y
    const until = Date.now() + FRONT_MS

    for (;;) {
      const now = await look()
      const frame = now?.windowFrame

      if (
        Date.now() >= until ||
        state() !== 'pointing' ||
        controller.grant()?.generation !== generation ||
        (aim.window
          ? matchesPointWindow(aim, now)
          : frame &&
            x >= frame.x &&
            y >= frame.y &&
            x < frame.x + frame.width &&
            y < frame.y + frame.height)
      )
        return now
      await wait(60)
    }
  }

  async function take(aim?: PointAim) {
    clearTimeout(aiming)
    if (state() !== 'pointing') return
    if (aim && 'width' in aim && !aim.window && !aim.picked) return fail()
    const gesture = controller.grant()?.generation
    let first: Sample | null = null
    let taken = false

    // Each try makes every check. The same window, changed for an instant, such as by a new title,
    // gets a second one instead of asking the person to click again. Another window never does.
    for (let tries = 0; !taken && tries < 2 && state() === 'pointing'; tries++) {
      const now = await (aim ? front(aim, gesture) : look())

      if (controller.grant()?.generation !== gesture) return
      if (aim && !matchesPointWindow(aim, now)) break
      if (first && (now?.windowId !== first.windowId || now.appPid !== first.appPid)) break
      first = now
      taken = await controller.capturePointing({ aim, seen: now })
      if (!now) break
    }
    if (!taken && controller.grant()?.generation !== gesture) return
    if (taken) {
      say(null)
      learned()
      options.learned?.()
    } else if (state() === 'pointing') await fail()
  }

  const onPointing: InputGuardOptions['onPointing'] = (gesture, _scope, aim) => {
    if (gesture === 'begin') begin()
    else if (gesture === 'cancel') {
      clearTimeout(aiming)
      undraw()
      controller.leavePointing()
    } else if (gesture === 'miss') void fail()
    else if (gesture === 'drag') {
      if (aim) drag(aim)
    } else void take(aim)
  }

  async function start() {
    const absent = await missing()

    if (absent) return say(absent)
    if (!begin()) return
    const generation = controller.grant()?.generation
    const armed = await guard()?.aim()

    if (controller.grant()?.generation !== generation) return
    if (!armed) return fail()
    aiming = setTimeout(() => controller.leavePointing(), AIM_MS)
  }

  function learned() {
    if (!lesson) return
    lesson = false
    changed()
  }

  /** The keys start to be heard as soon as macOS allows it, without closing the session. */
  async function watch() {
    const mine = watching
    const absent = await missing()

    if (mine !== watching) return
    if (absent) return say(absent)
    if (guard()?.health().tapActive === false) void guard()?.recover()
    if (problem === 'accessibility' || problem === 'screen') say(null)
    clearInterval(watching)
  }

  return {
    onPointing,
    previewLost: () => say('failed'),
    help: (): PointHelp => ({ problem, lesson }),
    ask(act: 'start' | 'fix' | 'seen') {
      if (act === 'seen') {
        learned()
        say(null)
      } else if (act === 'fix' && (problem === 'accessibility' || problem === 'screen'))
        options.ask(problem)
      else void start()

      return null
    },
    /** A session opened: says at once what is missing, and shows the example the first time. */
    open() {
      clearInterval(watching)
      watching = setInterval(() => void watch(), WATCH_MS)
      watching.unref()
      void watch()
      problem = null
      lesson = !existsSync(options.seen)
      if (lesson) writeFileSync(options.seen, '', { mode: 0o600 })
      changed()
    },
    close() {
      clearInterval(watching)
      clearTimeout(aiming)
      undraw()
      problem = null
      lesson = false
    },
  }
}

export type Pointer = Pick<ReturnType<typeof createPointing>, 'help' | 'ask'>
