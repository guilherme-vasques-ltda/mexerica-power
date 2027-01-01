// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Lets go of a password field on this Mac. A helper with nowhere to write is the app in front for a
// moment, and macOS and the browser turn the lock of the field off by themselves. No window of
// Mexerica takes a key or moves, and nobody moves the cursor out of the field.
import { spawn } from 'node:child_process'

import { ordinaryOrigin } from '../browser-page.ts'
import { watchFor } from '../step-evidence.ts'
import { sameTab, tabOf } from '../step-tab.ts'
import { nativeHelper } from '../windows.ts'

import type { registerDesktopLive } from '../../../skyberga/live/desktop-live.ts'
import type { createDesktopSession } from '../desktop-session.ts'
import type { SkybergaGrant } from '../../../../../../../packages/skyberga/src/v1.3.ts'
import type { YoursDeps } from './yours.ts'

type Core = Pick<
  NonNullable<ReturnType<typeof createDesktopSession>>,
  'controller' | 'runtime' | 'work' | 'root' | 'driver' | 'visible'
>
type Hands = NonNullable<ReturnType<typeof registerDesktopLive>['password']>
type Mode = SkybergaGrant['mode']

const FREE = { watchMs: 3000, pollMs: 50 }
const TOLD = { watchMs: 1500, pollMs: 50 }

/** The helper that takes the keys. `front`: it has them. */
function takeKeys(helper: string) {
  const child = spawn(helper, ['--take-keys'], { stdio: ['pipe', 'pipe', 'ignore'] })
  let front = false

  child.stdout.once('data', () => {
    front = true
  })
  child.on('error', () => {})
  child.stdin.on('error', () => {})
  child.once('exit', () => {
    front = false
  })

  return {
    front: () => front,
    stop() {
      child.stdin.end()
    },
  }
}

export function yoursOnDesktop(
  { controller, runtime, work, root, driver, visible }: Core,
  hands: Hands,
  keysOf = () => takeKeys(nativeHelper(root, 'guard')),
): YoursDeps {
  const secure = () => runtime.guard?.health().secureInput ?? true
  let held: { bundleId: string; mode: Mode; keys: ReturnType<typeof keysOf> } | null = null

  async function setMode(mode: Mode) {
    const grant = controller.grant()

    if (!grant || grant.mode === mode) return true
    const { sessionId, generation } = grant

    return (await controller.command(grant, { type: 'setMode', sessionId, generation, mode })).ok
  }

  return {
    look: async (signal) => {
      const grant = controller.grant()

      return grant && hands.sees(grant, signal)
    },
    async where() {
      // The one helper that numbers the tabs, as for the steps.
      const front = visible(await driver.probe())

      return (
        front && {
          window: { ...front, site: ordinaryOrigin(front.pages) },
          tab: tabOf(front),
        }
      )
    },
    secure,
    locked() {
      const grant = controller.grant()
      const snapshot = grant && controller.snapshot(grant)

      return snapshot?.state === 'paused_human' && snapshot.pauseReason === 'secureInput'
    },
    paused: work.paused,
    resume: () => work.resume(),
    async behind({ bundleId, appPid, windowId }, turnId, tab) {
      const grant = controller.grant()

      if (!grant || grant.mode === 'show' || !bundleId || held) return false
      const keys = keysOf()

      held = { bundleId, mode: grant.mode, keys }
      const free = await watchFor(
        () => (keys.front() && !secure() ? true : null),
        new AbortController().signal,
        FREE,
      )

      if (!free) return false
      // Nothing tells the tab of a window that is behind once the steps go on, so it is told here.
      const there = await watchFor(
        () => driver.probe(undefined, { appPid, windowId }),
        new AbortController().signal,
        TOLD,
      )

      // A number from a helper that started again says nothing of the one before it.
      if (!there || (tab && !sameTab(tab, tabOf(there)))) return false
      // In the background a window may be covered, and only its buttons are pressed.
      if (!(await setMode('background'))) return false
      hands.pin(bundleId, grant.sessionId, turnId)

      return work.resume()
    },
    async back() {
      if (!held) return
      const { bundleId, mode, keys } = held

      hands.unpin()
      // Before the page is in front again, where its field could take the cursor back.
      const asBefore = await setMode(mode)

      await hands.open({ bundleId, name: '', sensitive: false, ownApp: false }).catch(() => {})
      keys.stop()
      held = null
      if (!asBefore) await setMode(mode)
    },
  }
}
