// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What may be saved: simple steps the engine takes as they are, that pay and delete nothing,
// say who they send to and hold no secret. It is asked when saving, when editing and again before each run.
import {
  MAX_SAVED_STEPS,
  isSavedStep,
} from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import { asApproval } from '../approve-step.ts'
import { endingOfLabel } from '../label-ending.ts'
import { questionOf } from '../step-activity.ts'
import { goesOut, readWorkSteps } from '../work-step.ts'

import { cleanUrl, spellsSecret, stepHoldsSecret } from './secrets.ts'

import type { SavedStep, Unsavable } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { WorkStep } from '../work-step.ts'

export type Problem = { why: Unsavable; at?: number }
type EngineStep = Exclude<SavedStep, { action: 'volume' }>

export const forEngine = (step: SavedStep): step is EngineStep => step.action !== 'volume'

/** Saved steps as the engine reads them. A send becomes the click or the key that does it. */
export const engineSteps = (steps: readonly SavedStep[]) =>
  readWorkSteps(
    steps
      .filter(forEngine)
      .map((step) =>
        step.action === 'send'
          ? { ...step, action: 'keys' in step ? 'keys' : 'click', ends: 'send' }
          : step,
      ),
  )?.map(asApproval) ?? null

/** It sends what its own button says it does, and neither pays nor deletes. */
function onlySends(step: WorkStep) {
  const { selector } = step

  return (
    step.ends === 'send' &&
    questionOf(step).kind === 'send' &&
    (!selector || endingOfLabel(selector.redactedLabel, selector.role) !== 'delete')
  )
}

/** Null when all of it may be saved. */
export function unsavable(steps: readonly SavedStep[]): Problem | null {
  if (!steps.length) return { why: 'nothing' }
  if (steps.length > MAX_SAVED_STEPS) return { why: 'long' }
  const secret = steps.findIndex(stepHoldsSecret)

  if (secret >= 0) return { why: 'secret', at: secret }
  if (spellsSecret(steps)) return { why: 'secret' }
  const places = steps.flatMap((step, at) => (forEngine(step) ? [at] : []))

  // Read together: a Return after a message sends it, and alone it does not.
  for (const at of places) if (!engineSteps([steps[at]!])) return { why: 'other', at }
  const read = engineSteps(steps)

  if (!read) return { why: 'other' }
  const ends = read.findIndex((step, at) =>
    steps[places[at]!]!.action === 'send'
      ? !onlySends(step)
      : step.ends !== 'approve' && goesOut(step),
  )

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

// eslint-disable-next-line sonarjs/function-return-type
function savedSend(work: WorkStep): SavedStep | Unsavable {
  const { direct, selector, step, mark, recipient } = work

  const plainClick =
    step?.action === 'click' && !step.args.to && (work.said.action ?? 'click') === 'click'

  if (!onlySends(work) || (step && !plainClick)) return 'ends'
  const how =
    direct?.action === 'keys'
      ? { keys: direct.keys }
      : selector && { role: selector.role, label: selector.redactedLabel }
  const send = {
    action: 'send',
    what: mark?.what ?? 'other',
    ...(recipient && { to: recipient }),
    ...how,
  }

  return isSavedStep(send) ? send : 'ends'
}

/** A step the engine has done, as it would be saved, or why it cannot be. */
// eslint-disable-next-line sonarjs/function-return-type
export function savedStepOf(work: WorkStep): SavedStep | Unsavable {
  if (work.saveAs || work.chooseDesktop || work.name || work.keepsGoing) return 'other'
  const { ends, what, to, until_stopped, ...said } = work.said

  if (work.ends && work.ends !== 'approve') return savedSend(work)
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
