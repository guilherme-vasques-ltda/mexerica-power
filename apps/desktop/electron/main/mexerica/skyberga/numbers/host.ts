// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The numbers in the app: the reading, the drawing, Esc and the click of the chosen one.
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

import { isActionIntent } from '../../../../../../../packages/skyberga/src/v1.3.ts'
import { actionOutcome } from '../../../skyberga/live/live-tool-bridge.ts'
import { windowSelector } from '../driver-window.ts'
import { secondLook } from '../second-look.ts'
import { effectiveQuickSettings } from '../settings-wire.ts'
import { sameSurface } from '../surface-policy.ts'
import { withoutFillers } from '../voice/fillers.ts'
import { createNumbers } from './session.ts'
import { stamp } from './targets.ts'
import { numberCommand } from './words.ts'
import type { NumberCommand } from './words.ts'

import type { BarNumbers } from '../../../../../../../packages/skyberga/src/bar.ts'
import type { createDesktopSession } from '../desktop-session.ts'
import type { QuickRunError, QuickRunResult } from '../quick-runner-types.ts'
import type { Reading } from './session.ts'

/** What the bar reads of the numbers and asks of them. */
export type NumbersBar = {
  bar: () => { numbers?: BarNumbers | null }
  ask: (act: 'show' | 'hide' | 'next' | 'previous') => null
}

/** How long a request waits for the connection before the person is told to ask again. */
const BACK_MS = 10_000

type Core = NonNullable<ReturnType<typeof createDesktopSession>>
type Keys = {
  register: (key: string, press: () => void) => boolean
  unregister: (key: string) => void
}

export function createNumbersHost(core: Core, keys: Keys, changed: () => void) {
  const enabled = () => {
    const quick = effectiveQuickSettings(core.values())

    return quick.enabled && quick.instant && quick.numbers
  }
  const stopped = () => {
    const grant = core.controller.grant()
    const state = grant && core.controller.snapshot(grant)?.state

    return !enabled() || !state || state === 'stopped' || state === 'paused_human'
  }

  const disconnected = () => {
    const grant = core.controller.grant()
    const now = grant && core.controller.snapshot(grant)

    return now?.state === 'paused_human' && now.pauseReason === 'disconnected'
  }

  async function back() {
    for (let waited = 0; waited < BACK_MS && disconnected(); waited += 250) await sleep(250)

    return !disconnected()
  }

  async function read(): Promise<Reading | 'protected' | null> {
    const grant = core.controller.grant()
    const signal = grant && core.controller.signalFor(grant)

    if (!grant || !signal || stopped()) return null
    let seen: Awaited<ReturnType<Core['lookInFront']>> = null
    const admitted = await secondLook(
      async () => {
        seen = await core.lookInFront(signal)

        return seen
      },
      (front) => core.runtime.checkCapture(grant, front),
    )

    if (admitted.kind === 'policy_denied') return 'protected'
    if (admitted.kind !== 'allowed') return null
    const window = core.driver.metadata(admitted.surface, seen)

    if (!window || !sameSurface(admitted.surface, window)) return null
    const target = windowSelector(window, 'numbers')
    const address = { appPid: target.appPid, windowId: target.windowId }

    core.driver.snapshot.readWhole(address)
    try {
      const snapshot = await core.driver.snapshot({ grant, target }, signal)

      return snapshot && { snapshot, window: address }
    } finally {
      core.driver.snapshot.readWhole(null)
    }
  }

  async function press(
    { snapshot, window }: Reading,
    identity: string,
    said: string,
  ): Promise<QuickRunError | null> {
    const grant = core.controller.grant()

    if (!grant || stopped()) return 'quick_paused'
    if (grant.mode !== 'act') return 'quick_not_allowed'
    const signal = core.controller.signalFor(grant)
    const seen = signal ? await core.lookInFront(signal) : null
    const front = seen && core.driver.metadata(window, seen)
    const expected = stamp(snapshot, identity)

    console.log(`[numbers] press front=${String(Boolean(front))} same=${String(front?.surfaceIdentity === snapshot.surfaceIdentity)} stamp=${String(Boolean(expected))}`)
    if (!front || front.surfaceIdentity !== snapshot.surfaceIdentity || !expected)
      return 'quick_point_first'
    const requestId = randomUUID()
    const turnId = randomUUID()
    const intent = {
      grant,
      requestId,
      browser: null,
      action: 'click' as const,
      args: { button: 'left' as const },
      target: windowSelector(front, 'quick-click'),
    }

    if (!core.current(grant) || !isActionIntent(intent)) return 'quick_point_first'
    // A button that pays asks first, as "click there" on it does.
    core.purchase.asked(said, true)
    core.driver.snapshot.readWhole(window)
    try {
      const result = await core.pointed.numbered(
        requestId,
        identity,
        (now) =>
          now.surfaceIdentity === snapshot.surfaceIdentity && stamp(now, identity) === expected,
        () => core.runtime.submit(intent, turnId),
      )
      const outcome = actionOutcome(result)

      console.log(`[numbers] outcome ${JSON.stringify(outcome)} ${JSON.stringify(result).slice(0, 500)}`)

      if (outcome.ok || outcome.reason === 'unconfirmed') return null
      const { reason } = outcome

      if (reason === 'cancelled') return 'quick_review_cancelled'
      if (reason === 'live_paused') return 'quick_paused'

      return reason === 'protected_app' || reason === 'locked'
        ? 'quick_protected_app'
        : 'quick_point_first'
    } finally {
      core.driver.snapshot.readWhole(null)
      core.purchase.forget()
      core.runtime.finishTurn(grant, turnId)
    }
  }

  const numbers = createNumbers({
    read,
    press,
    stopped,
    back,
    changed,
    asking: () => core.hold.current() !== null,
    draw: (badges) => core.overlay.numbers(badges),
    onEscape(leave) {
      const taken = keys.register('Escape', leave)

      return () => {
        if (taken) keys.unregister('Escape')
      }
    },
  })

  // Whatever starts acting takes the numbers: Esc is then free to pause it.
  core.controller.subscribe(({ state }) => {
    if ((state === 'acting' || state === 'awaiting_approval') && numbers.showing()) numbers.hide()
  })

  async function does(command: NumberCommand, text: string): Promise<QuickRunResult> {
    let error: QuickRunError | null = null

    if (command.kind === 'show') error = await numbers.show(text)
    else if (command.kind === 'choose') error = await numbers.choose(command.number, text)
    else if (command.kind === 'hide') numbers.hide()
    else if (command.kind === 'next') numbers.next(text)
    else numbers.previous(text)

    return error
      ? { handled: true, ok: false, intent: 'click_label', error }
      : { handled: true, ok: true, intent: 'click_label' }
  }

  return {
    bar: () => (enabled() ? { numbers: numbers.current() } : {}),
    ask(act: 'show' | 'hide' | 'next' | 'previous') {
      if (enabled()) void numbers[act]()

      return null
    },
    /**
     * Null at once when the words are about something else: nothing else waits for this. `taken`
     * runs first when they are about the numbers.
     */
    hears(text: string, taken: () => void): Promise<QuickRunResult> | null {
      const said = withoutFillers(text)
      const command = enabled() ? numberCommand(said, numbers.current() !== null) : null

      // A number said after they went away is about whatever the screen has now.
      if (!command || (command.kind === 'choose' && !numbers.showing())) return null
      taken()

      return does(command, said)
    },
  }
}
