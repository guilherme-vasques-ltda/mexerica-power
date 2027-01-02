// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// In the background, the app a request works in stays where it is, covered by what the person is
// using. Its buttons and its menus answer there. What does not work there yet, such as keys, brings
// the app to the front first, and so does a browser, which stops drawing a page nobody can see.
import { isBrowserApp } from '../../../mexerica/own-desktop.ts'

import { refused } from '../../skyberga/live/live-transport.ts'
import { liveDirectTool } from './live-actions.ts'
import { offScreen } from './work-step.ts'

import type { createDesktopSession } from './desktop-session.ts'
import type { Deps, LiveDirectStep, StillThere } from './live-actions.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { WindowAddress } from './safety-gate.ts'
import type { WorkStep } from './work-step.ts'

type Session = NonNullable<ReturnType<typeof createDesktopSession>>
type Core = Pick<Session, 'screenAllowed' | 'appsAllowed'> & {
  controller: Pick<Session['controller'], 'grant'>
  runtime: Pick<Session['runtime'], 'checkCapture' | 'checkKey'>
  driver: Pick<Session['driver'], 'windowOf' | 'focus' | 'metadata'>
}

/** Controls that do what they are for when asked, with no pointer and nothing opened on the screen. */
const PRESSED = new Set(['AXButton', 'AXCheckBox', 'AXRadioButton', 'AXDisclosureTriangle'])

const pressedThere = ({ step, selector }: WorkStep) =>
  step?.action === 'click' &&
  step.args.button === 'left' &&
  !step.args.to &&
  PRESSED.has(selector?.role ?? '')

export function createBehind(core: Core, deps: Deps) {
  const { driver, runtime } = core
  const front = liveDirectTool(deps)
  /** The app this request works in, and the session and request that chose it. */
  let held: { bundleId: string; sessionId: string; pinned?: true } | null = null
  let turnId = ''

  const works = (grant: SkybergaGrant | null) =>
    deps.platform === 'darwin' && grant?.mode === 'background'

  /** That window while it is behind. Undefined when the place is the window in front, as always. */
  function look(grant: SkybergaGrant | null) {
    if (!held || !works(grant) || held.sessionId !== grant?.sessionId) return undefined
    const window =
      core.screenAllowed() && core.appsAllowed()
        ? driver.windowOf(held.bundleId, held.pinned)
        : null

    return window?.focused ? undefined : window
  }

  const checkCapture: Deps['checkCapture'] = (grant) => {
    const window = look(grant)

    return window === undefined
      ? runtime.checkCapture(grant)
      : runtime.checkCapture(grant, window, true)
  }

  const there = liveDirectTool({
    ...deps,
    checkCapture,
    checkKey: (grant, keys, target) => runtime.checkKey(grant, keys, target, look(grant), true),
    surface: () => {
      const window = look(core.controller.grant())

      return window === undefined ? deps.surface() : window
    },
    focus: (surface) => driver.focus(surface, true),
    sendWindow: (grant, input, target, signal) =>
      deps.sendWindow(grant, input, { ...target, behind: true }, signal),
    apps: {
      ...deps.apps,
      async open({ bundleId, name }) {
        if (isBrowserApp({ bundleId, name }) || !driver.windowOf(bundleId))
          throw new Error('This app has to come to the front')
        held = { bundleId, sessionId: core.controller.grant()?.sessionId ?? '' }
      },
    },
  })

  /** Brings the app of this request to the front. True when it is there. */
  async function raise(grant: SkybergaGrant, signal: AbortSignal) {
    if (!held || look(grant) === undefined) return true
    const { ok } = await front({ action: 'switch_app', app: held.bundleId }, grant, signal)

    return ok && look(grant) === undefined
  }

  return {
    coldOpenProof: Boolean(deps?.coldPage),
    checkCapture,
    cursor: (target: WindowAddress) => driver.focus(target, true),
    metadata: (target: WindowAddress) =>
      driver.metadata(target, look(core.controller.grant()) ?? undefined),
    turn(next: string) {
      if (next !== turnId) held = null
      turnId = next
    },
    /** Keeps this window as the place while it is covered: a browser too, for one press. */
    pin(this: void, bundleId: string, sessionId: string, turn: string) {
      held = { bundleId, sessionId, pinned: true }
      turnId = turn
    },
    unpin(this: void) {
      held = null
    },
    reach: async (step: WorkStep, grant: SkybergaGrant, signal: AbortSignal) =>
      pressedThere(step) || raise(grant, signal),
    async direct(
      step: LiveDirectStep,
      grant: SkybergaGrant,
      signal: AbortSignal,
      still?: StillThere,
    ) {
      // It works on the disk or on a setting, so the app in front stays where it is.
      if (offScreen({ direct: step })) return front(step, grant, signal, still)
      const opens = step.action === 'open_app' || step.action === 'switch_app'

      if (opens || step.action === 'open_url') held = null
      if (opens && works(grant)) {
        const chosen = await there(step, grant, signal, still)

        if (held) return chosen
      }
      if (step.action === 'menu' && look(grant)) {
        const result = await there(step, grant, signal, still)

        // Apps turn off most items about a window while they are behind: nothing was pressed then.
        if (result.ok || result.reason !== 'not_found') return result
      }
      if (!(await raise(grant, signal))) return refused('target_changed')

      return front(step, grant, signal, still)
    },
  }
}
