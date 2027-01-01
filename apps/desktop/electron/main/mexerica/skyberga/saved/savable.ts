// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What may be saved: simple steps the engine takes as they are, that send, pay and delete nothing
// and hold no secret. It is asked when saving, when editing and again before each run.
import {
  MAX_SAVED_STEPS,
  isSavedStep,
} from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import { readWorkSteps } from '../work-step.ts'

import { cleanUrl, spellsSecret, stepHoldsSecret } from './secrets.ts'

import type { SavedStep, Unsavable } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { WorkStep } from '../work-step.ts'

export type Problem = { why: Unsavable; at?: number }
type EngineStep = Exclude<SavedStep, { action: 'volume' }>

export const forEngine = (step: SavedStep): step is EngineStep => step.action !== 'volume'

/** Null when all of it may be saved. */
export function unsavable(steps: readonly SavedStep[]): Problem | null {
  if (!steps.length) return { why: 'nothing' }
  if (steps.length > MAX_SAVED_STEPS) return { why: 'long' }
  const secret = steps.findIndex(stepHoldsSecret)

  if (secret >= 0) return { why: 'secret', at: secret }
  if (spellsSecret(steps)) return { why: 'secret' }
  const places = steps.flatMap((step, at) => (forEngine(step) ? [at] : []))

  // Read together: a Return after a message sends it, and alone it does not.
  for (const at of places) if (!readWorkSteps([steps[at]])) return { why: 'other', at }
  const read = readWorkSteps(steps.filter(forEngine))

  if (!read) return { why: 'other' }
  const ends = read.findIndex((step) => step.ends !== null)

  return ends >= 0 ? { why: 'ends', at: places[ends] } : null
}

const WRITES = new Set([
  'click',
  'double_click',
  'right_click',
  'type',
  'scroll',
  'keys',
  'menu',
  'window_scroll',
])

/** A step the engine has done, as it would be saved, or why it cannot be. */
// eslint-disable-next-line sonarjs/function-return-type
export function savedStepOf(work: WorkStep): SavedStep | Unsavable {
  if (work.ends) return 'ends'
  if (work.saveAs || work.chooseDesktop || work.name || work.keepsGoing) return 'other'
  const { ends, what, to, until_stopped, ...said } = work.said
  const action = typeof said.action === 'string' ? said.action : 'click'

  if (action === 'open_app' || action === 'switch_app')
    return typeof said.app === 'string' ? { action: 'open_app', app: said.app } : 'other'
  if (action === 'open_url') {
    const url = typeof said.url === 'string' ? cleanUrl(said.url) : null

    return url ? { action, url } : 'secret'
  }
  if (said.to_role !== undefined || !WRITES.has(action)) return 'other'
  const scrolls = action === 'scroll' || action === 'window_scroll'

  const step = { ...(scrolls && { amount: 3 }), ...said, action }

  return isSavedStep(step) ? step : 'other'
}
