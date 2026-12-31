// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Finder edits a name in a small window of its own. While the steps are in it, erasing is not
// deleting and Return only confirms the name. A step meant for that field never lands on the
// selected file once the field is gone.
import { fitsNameField } from './live-keys.ts'
import type { LiveDirectStep } from './live-direct-step.ts'
import type { AxFacts } from './confirm-policy.ts'
import type { WindowInput } from './live-keys.ts'
import { sameSurface } from './safety-gate.ts'
import { pauseFor } from './step-evidence.ts'
import { returns } from './work-step.ts'

import type { CaptureAdmission, SurfaceIdentity } from './safety-gate.ts'
import type { StepWindow } from './window-view.ts'
import type { WorkStep } from './work-step.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

/** A name field takes this long at most to show after its Return. */
const APPEARS_MS = 1000

/** A name field is a window of its own with no tree to aim in: the helper writes in it. */
export const directOf = (step: WorkStep): LiveDirectStep | null =>
  step.direct ??
  (step.name && step.step.action === 'type_text'
    ? { action: 'name_text', text: step.step.args.text }
    : null)

/** The Finder window in front, when it is the field where a name is being edited. */
export function nameFieldOf(
  admitted: CaptureAdmission,
  focus: (target: SurfaceIdentity) => AxFacts | null,
) {
  if (admitted.kind !== 'allowed' || admitted.surface.bundleId !== 'com.apple.finder') return null

  return focus(admitted.surface)?.nameField ? admitted.surface : null
}

/** Text for a name counts only once the helper read it back. */
export const unreadName = (input: WindowInput, result: { verification?: string }) =>
  input.action === 'name_text' && result.verification !== 'verified'

const keysOf = ({ direct }: WorkStep) => (direct?.action === 'keys' ? direct.keys : null)
const fits = (step: WorkStep) => {
  if (step.step) return step.step.action === 'type_text' && step.selector.role === 'AXTextField'
  const keys = keysOf(step)

  return keys !== null && fitsNameField(keys)
}
/** Return confirms the name and Escape gives it up: either way the field is gone. */
const closes = (step: WorkStep) => returns(step.direct) || keysOf(step) === 'escape'
/** On a file instead of the field, this would erase or rename something. */
const removes = (step: WorkStep) => !!step.step || /delete|backspace/.test(keysOf(step) ?? '')

function inField(step: WorkStep): WorkStep {
  const said = step.asked ?? step

  return { ...said, ends: null, marked: false, mark: null, stays: true, name: true }
}

export function createNameSteps(
  field: (grant: SkybergaGrant) => SurfaceIdentity | null,
  front: (grant: SkybergaGrant) => StepWindow | null,
) {
  let session = ''
  let request = ''
  let open: SurfaceIdentity | null = null
  /** A Return in Finder, outside a field, may be opening one: held while what follows fits a field. */
  let asked = false
  /** That field is waited for once, by the step right after the Return. */
  let due = false
  const forget = () => {
    open = null
    asked = false
    due = false
  }

  return {
    /**
     * Before the step at `index` runs: what is in a name field is rewritten as such, up to the Return
     * that closes it. False when the field a step was meant for is not there.
     */
    async take(
      steps: WorkStep[],
      index: number,
      { grant, turnId }: { grant: SkybergaGrant; turnId: string },
      signal: AbortSignal,
    ) {
      if (session !== grant.sessionId) {
        session = grant.sessionId
        forget()
      }
      // A Return of an earlier request says nothing about this one, nor does a name left open
      // once the person is in another app.
      if (request !== turnId) {
        request = turnId
        asked = false
        due = false
        if (front(grant)?.bundleId !== 'com.apple.finder') open = null
      }
      const step = steps[index]!

      if (!fits(step)) {
        forget()

        return true
      }
      const until = performance.now() + (due ? APPEARS_MS : 0)

      due = false
      let now = field(grant)

      while (!now && performance.now() < until && !signal.aborted) {
        await pauseFor(50, signal)
        now = field(grant)
      }
      if (now && (!open || sameSurface(now, open))) {
        open = now
        for (let at = index; at < steps.length && fits(steps[at]!); at++) {
          steps[at] = inField(steps[at]!)
          if (closes(steps[at]!)) break
        }

        return true
      }
      // A Return meant to commit the name would send what is written in another app. One that
      // sends to someone has its own count and check.
      const strays =
        returns(step.direct) &&
        !(step.ends === 'send' && step.recipient) &&
        (open !== null || front(grant)?.bundleId !== 'com.apple.finder')

      if (!(open || asked) || !(removes(step) || strays)) return true
      // Refusing once is not enough: asking again would reach the files just the same.
      open = null
      asked = true

      return false
    },
    /** A step went out to `bundleId`. */
    sent(step: WorkStep, bundleId: string | undefined) {
      if (step.name && closes(step)) open = null
      due = !step.name && returns(step.direct) && bundleId === 'com.apple.finder'
      asked = due || (asked && !step.name && !closes(step))
    },
  }
}
