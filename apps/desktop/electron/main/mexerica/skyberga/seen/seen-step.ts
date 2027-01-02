// The two steps about what has no name, as the AI writes them.
import type { LiveDirectStep } from '../live-direct-step.ts'
import type { SeenStep } from './flow.ts'

const inGrid = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1000
const only = (value: Record<string, unknown>, ...fields: string[]) =>
  Object.keys(value).length === fields.length && fields.every((name) => Object.hasOwn(value, name))

/** Null when it is neither of them, or not whole. */
export function readSeenStep(value: Record<string, unknown>): SeenStep | null {
  const { action, picture, x, y, sees, risky } = value

  if (action === 'see_window') return only(value, 'action') ? { action } : null
  if (action !== 'click_seen' || !only(value, 'action', 'picture', 'x', 'y', 'sees', 'risky'))
    return null

  return typeof picture === 'string' &&
    /^[a-f0-9-]{36}$/u.test(picture) &&
    inGrid(x) &&
    inGrid(y) &&
    typeof sees === 'string' &&
    sees.trim().length > 0 &&
    sees.length <= 200 &&
    typeof risky === 'boolean'
    ? { action, picture, x, y, sees, risky }
    : null
}

export const isSeenStep = (step: LiveDirectStep | null): step is SeenStep =>
  step?.action === 'see_window' || step?.action === 'click_seen'
