import { isBounds } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { Bounds, GuardEvent } from '../../../../../../packages/skyberga/src/v1.3.ts'

export type Scope = Pick<GuardEvent, 'sessionId' | 'generation'>
export type PointAt = { x: number; y: number }
type PointWindow = { windowId: number; appPid: number }
/** What the person picked: the item under a click, or the area they dragged over. */
export type PointAim = (PointAt | Bounds) & { picked?: string; window?: PointWindow }
/** `miss` is a press with no window under it: nothing is taken, and the person is told. */
export type Gesture = 'begin' | 'end' | 'cancel' | 'miss' | 'drag' | 'pick'
type Pointing = { gesture: Gesture; aim?: PointAim; current: boolean }

const PLAIN = ['begin', 'end', 'cancel', 'miss'] as const

export function sameScope(left: Scope, right: Scope): boolean {
  return left.sessionId === right.sessionId && left.generation === right.generation
}

function pointOf(value: unknown): PointAt | undefined {
  const { x, y } = (value ?? {}) as Partial<Record<'x' | 'y', unknown>>

  return Number.isFinite(x) && Number.isFinite(y) ? { x: x as number, y: y as number } : undefined
}

function windowOf(value: unknown): PointWindow | undefined {
  const { windowId, appPid } = (value ?? {}) as Partial<PointWindow>

  return windowId &&
    Number.isSafeInteger(windowId) &&
    windowId > 0 &&
    appPid &&
    Number.isSafeInteger(appPid) &&
    appPid > 0
    ? { windowId, appPid }
    : undefined
}

export function matchesPointWindow(aim: PointAim, seen: PointWindow | null): boolean {
  if (!aim.window) return !('width' in aim) || !!aim.picked

  return seen?.windowId === aim.window.windowId && seen.appPid === aim.window.appPid
}

/** One gesture frame of the helper, or null when it is not one. */
export function readPointing(
  { gesture, at, region, picked, window: address, ...from }: Record<string, unknown>,
  scope: Scope,
): Pointing | null {
  // Pointing itself starts a generation, so what comes right after may still name the one before.
  const current =
    gesture === 'begin' ? sameScope(from as Scope, scope) : from.sessionId === scope.sessionId
  const plain = PLAIN.find((name) => name === gesture)

  if (plain) return { gesture: plain, current }
  const aim = isBounds(region) ? region : pointOf(at)

  if (picked !== undefined) {
    if (
      address !== undefined ||
      gesture !== 'pick' ||
      !aim ||
      typeof picked !== 'string' ||
      !picked
    )
      return null

    return { gesture, aim: { ...aim, picked }, current: sameScope(from as Scope, scope) }
  }

  if (address !== undefined) {
    const window = windowOf(address)

    return (gesture === 'pick' || gesture === 'drag') && aim && window
      ? { gesture, aim: { ...aim, window }, current }
      : null
  }

  return (gesture === 'pick' || gesture === 'drag') && aim ? { gesture, aim, current } : null
}
