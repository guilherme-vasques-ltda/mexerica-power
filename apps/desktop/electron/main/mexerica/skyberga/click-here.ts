// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// "Click this": what is under the mouse, with no name and no model. The click itself is an ordinary
// step, with the same locks and the same countdown before something is sent or deleted.
import { randomUUID } from 'node:crypto'

import { isActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { actionOutcome } from '../../skyberga/live/live-tool-bridge.ts'
import { createAxResolver } from './ax-resolver.ts'
import { windowSelector } from './driver-window.ts'
import { effectiveQuickSettings } from './settings-wire.ts'
import { sameSurface } from './surface-policy.ts'

import type { createDesktopSession } from './desktop-session.ts'
import type { PointAt } from './pointing-wire.ts'
import type { QuickRunError, QuickRunResult } from './quick-runner-types.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

type Resolver = ReturnType<typeof createAxResolver>
type Button = 'left' | 'right' | 'double'
type Core = Pick<
  NonNullable<ReturnType<typeof createDesktopSession>>,
  'controller' | 'current' | 'driver' | 'pointed' | 'runtime' | 'values'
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
  const places = new Map<string, PointAt>()
  const resolver: Resolver = {
    ...byName,
    async resolve(snapshot, query, signal) {
      const at = places.get(query.requestId)

      if (!at) return byName.resolve(snapshot, query, signal)
      const target = signal.aborted ? null : byName.point(snapshot, at)

      console.error('[clicar] alvo', JSON.stringify(target && { s: target.target.semantic, lock: target.lock, clickLock: target.clickLock }), JSON.stringify(snapshot.nodes.filter((n) => n.frame && at.x >= n.frame.x && at.y >= n.frame.y && at.x < n.frame.x + n.frame.width && at.y < n.frame.y + n.frame.height).map((n) => [n.index, n.parent_index, n.depth, n.role, n.label?.slice(0, 40), n.title?.slice(0, 40), n.enabled, !!n.element_token])).slice(0, 1500))

      return target && !HOLDERS.has(target.target.semantic.role)
        ? { target, risk: query.floor }
        : { error: 'target_not_found' }
    },
  }

  return {
    resolver,
    async at<T>(requestId: string, place: PointAt, step: () => Promise<T>): Promise<T> {
      places.set(requestId, place)
      try {
        return await step()
      } finally {
        places.delete(requestId)
      }
    },
  }
}

const LOOKS = 3
const WAKES_MS = 400

/**
 * A browser still opening its page may not answer in time. Nothing was sent, so it is asked again,
 * while the same window is in front: the mouse was over that one.
 */
async function admit(core: Core, grant: SkybergaGrant) {
  let admitted = core.runtime.checkCapture(grant)

  if (admitted.kind !== 'comm_error') return admitted
  const front = core.driver.surface()

  if (!front) return admitted
  for (let look = 1; look < LOOKS && admitted.kind === 'comm_error'; look++) {
    await new Promise((resolve) => setTimeout(resolve, WAKES_MS))
    const now = core.driver.surface()

    if (!now || !sameSurface(front, now)) return admitted
    admitted = core.runtime.checkCapture(grant)
  }
  if (admitted.kind === 'allowed' && !sameSurface(front, admitted.surface))
    return { kind: 'comm_error' } as const

  return admitted
}

const cursorNow = async (): Promise<PointAt> =>
  (await import('electron')).screen.getCursorScreenPoint()

async function click(
  core: Core,
  grant: SkybergaGrant,
  button: Button,
  cursor: typeof cursorNow,
): Promise<QuickRunError | null> {
  if (core.controller.snapshot(grant)?.state === 'paused_human') return 'quick_paused'
  if (grant.mode !== 'act') return 'quick_not_allowed'
  const place = await cursor()
  const admitted = await admit(core, grant)

  console.error('[clicar] captura', admitted.kind)
  if (admitted.kind === 'policy_denied') return 'quick_protected_app'
  const window = admitted.kind === 'allowed' && core.driver.metadata(admitted.surface)
  const requestId = randomUUID()
  const intent = window && {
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
    const result = await core.pointed.at(requestId, place, () =>
      core.runtime.submit(intent, turnId),
    )
    const outcome = actionOutcome(result)

    console.error('[clicar] fim', JSON.stringify(result).slice(0, 600), JSON.stringify(outcome), JSON.stringify(place))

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
): Promise<QuickRunResult | null> {
  const button = clicksHere(text)

  if (!button) return null
  const quick = effectiveQuickSettings(core.values())
  const grant = core.controller.grant()

  if (!quick.enabled || !quick.instant || !grant) return null
  const error = await click(core, grant, button, cursor)

  return error
    ? { handled: true, ok: false, intent: 'click_label', error }
    : { handled: true, ok: true, intent: 'click_label' }
}
