// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// "Click this": what is under the mouse, with no name and no model. The click itself is an ordinary
// step, with the same locks and the same countdown before something is sent or deleted.
import { randomUUID } from 'node:crypto'

import { isActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { actionOutcome } from '../../skyberga/live/live-tool-bridge.ts'
import { createAxResolver, members as windowMembers } from './ax-resolver.ts'
import { windowSelector } from './driver-window.ts'
import { effectiveQuickSettings } from './settings-wire.ts'
import { secondLook } from './second-look.ts'
import { sameSurface } from './surface-policy.ts'

import type { createDesktopSession } from './desktop-session.ts'
import type { AxSnapshot } from './ax-resolver.ts'
import type { PointAt } from './pointing-wire.ts'
import type { QuickRunError, QuickRunResult } from './quick-runner-types.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

type Resolver = ReturnType<typeof createAxResolver>
type Button = 'left' | 'right' | 'double'
type Core = Pick<
  NonNullable<ReturnType<typeof createDesktopSession>>,
  'controller' | 'current' | 'driver' | 'lookInFront' | 'pointed' | 'runtime' | 'values'
>

const HERE = new Set(
  'isso nisso isto nisto aquilo naquilo aqui ai nesse neste this that it here'.split(' '),
)
const THING = new Set('botao link item campo button'.split(' '))
const VERBS: readonly (readonly [string, Button])[] = [
  ['clica com o botao direito', 'right'],
  ['clique com o botao direito', 'right'],
  ['clica duas vezes', 'double'],
  ['clique duas vezes', 'double'],
  ['clica', 'left'],
  ['clicar', 'left'],
  ['clique', 'left'],
  ['aperta', 'left'],
  ['right click', 'right'],
  ['double click', 'double'],
  ['click', 'left'],
  ['press', 'left'],
]

/** Only these words: with a name in them, the request is about that name. */
export function clicksHere(text: string): Button | null {
  const words = text
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/[.!]{1,3}$/u, '')
    .replace(/[\s-]+/gu, ' ')
  const verb = VERBS.find(([said]) => words.startsWith(`${said} `))

  if (!verb) return null
  const [here = '', thing, more] = words
    .slice(verb[0].length + 1)
    .replace(/^on /, '')
    .split(' ')

  return HERE.has(here) && (!thing || THING.has(thing)) && !more ? verb[1] : null
}

/** What only holds other things: a click in the middle of it is not a click under the mouse. */
const HOLDERS = new Set(
  'Browser Group LayoutArea List Outline ScrollArea Sheet SplitGroup TabGroup Table TextArea Toolbar Window'
    .split(' ')
    .map((role) => `AX${role}`),
)

/** The resolver of every step, where one step may be about a place instead of a name. */
export function createPointed(decide: Parameters<typeof createAxResolver>[0]) {
  const byName = createAxResolver(decide)
  const places = new Map<string, { at: PointAt; valid?: (snapshot: AxSnapshot) => boolean }>()
  const numbers = new Map<string, { identity: string; valid: (snapshot: AxSnapshot) => boolean }>()
  const resolver: Resolver = {
    ...byName,
    // After a question the control is found again, and the window must still be as it was numbered.
    reobserve(snapshot, initial) {
      const held = [...numbers.values()].find(({ identity }) => identity === initial.identity)

      return held && !held.valid(snapshot) ? null : byName.reobserve(snapshot, initial)
    },
    async resolve(snapshot, query, signal) {
      const number = numbers.get(query.requestId)

      if (number) {
        const found = windowMembers(snapshot).find(({ ax }) => ax.identity === number.identity)

        return found && !signal.aborted && number.valid(snapshot)
          ? { target: found.ax, risk: query.floor }
          : { error: 'target_changed' }
      }
      const place = places.get(query.requestId)

      if (!place) return byName.resolve(snapshot, query, signal)
      if (place.valid && !place.valid(snapshot)) return { error: 'target_changed' }
      const target = signal.aborted ? null : byName.point(snapshot, place.at)

      return target && !HOLDERS.has(target.target.semantic.role)
        ? { target, risk: query.floor }
        : { error: 'target_not_found' }
    },
  }

  return {
    resolver,
    /** One step on the control that got a number, and on nothing else. */
    async numbered<T>(
      requestId: string,
      identity: string,
      valid: (snapshot: AxSnapshot) => boolean,
      step: () => Promise<T>,
    ): Promise<T> {
      numbers.set(requestId, { identity, valid })
      try {
        return await step()
      } finally {
        numbers.delete(requestId)
      }
    },
    async at<T>(
      requestId: string,
      at: PointAt,
      step: () => Promise<T>,
      valid?: (snapshot: AxSnapshot) => boolean,
    ): Promise<T> {
      places.set(requestId, { at, valid })
      try {
        return await step()
      } finally {
        places.delete(requestId)
      }
    },
  }
}

const cursorNow = async (): Promise<PointAt> =>
  (await import('electron')).screen.getCursorScreenPoint()

async function click(
  core: Core,
  grant: SkybergaGrant,
  button: Button,
  cursor: typeof cursorNow,
  pending: () => boolean,
): Promise<QuickRunError | null> {
  if (core.controller.snapshot(grant)?.state === 'paused_human') return 'quick_paused'
  if (grant.mode !== 'act') return 'quick_not_allowed'
  const place = await cursor()
  const signal = core.controller.signalFor(grant)

  if (!signal) return 'quick_point_first'
  let seen: Awaited<ReturnType<Core['lookInFront']>> = null
  const admitted = await secondLook(
    async () => {
      seen = await core.lookInFront(signal)

      return seen
    },
    (front) => core.runtime.checkCapture(grant, front),
  )

  if (admitted.kind === 'policy_denied') return 'quick_protected_app'
  if (admitted.kind !== 'allowed') return 'quick_point_first'
  const window = core.driver.metadata(admitted.surface, seen)

  if (!window || !sameSurface(admitted.surface, window)) return 'quick_point_first'
  const now = await cursor()
  const flags = effectiveQuickSettings(core.values())

  if (!pending() || !flags.enabled || !flags.instant || now.x !== place.x || now.y !== place.y)
    return 'quick_point_first'
  if (core.controller.snapshot(grant)?.state === 'paused_human') return 'quick_paused'
  const requestId = randomUUID()
  const intent = {
    grant,
    requestId,
    browser: null,
    action: 'click',
    args: { button },
    target: windowSelector(window, 'quick-click'),
  }

  if (!core.current(grant) || !isActionIntent(intent)) return 'quick_point_first'
  const turnId = randomUUID()

  try {
    const result = await core.pointed.at(
      requestId,
      place,
      () => core.runtime.submit(intent, turnId),
      (snapshot) =>
        pending() &&
        snapshot.surfaceIdentity === window.identity &&
        (snapshot.site ?? null) === (window.site ?? null),
    )
    const outcome = actionOutcome(result)

    // It was sent, and nothing was seen to change: that is told on the bar.
    if (outcome.ok || outcome.reason === 'unconfirmed') return null
    const { reason } = outcome

    if (reason === 'cancelled') return 'quick_review_cancelled'
    if (reason === 'live_paused') return 'quick_paused'

    return reason === 'protected_app' || reason === 'locked'
      ? 'quick_protected_app'
      : 'quick_point_first'
  } finally {
    core.runtime.finishTurn(grant, turnId)
  }
}

/** Null when the words are about something else, or nothing here may act on them. */
export async function clickHere(
  core: Core,
  text: string,
  cursor = cursorNow,
  pending = () => true,
): Promise<QuickRunResult | null> {
  const button = clicksHere(text)

  if (!button) return null
  const quick = effectiveQuickSettings(core.values())
  const grant = core.controller.grant()

  if (!quick.enabled || !quick.instant || !grant) return null
  const error = await click(core, grant, button, cursor, pending)

  return error
    ? { handled: true, ok: false, intent: 'click_label', error }
    : { handled: true, ok: true, intent: 'click_label' }
}
