// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Reads fields back, to prove that they still show what was written there, with their window in
// front. Only fingerprints of the texts are compared.
import { sameSurface } from './safety-gate.ts'

import type { CaptureAdmission } from './safety-gate.ts'
import type { DraftCheck } from './step-draft.ts'
import type { Place } from './step-place.ts'
import type { Sight, StepWindow } from './window-view.ts'
import type { WorkStep } from './work-step.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

export type ReadBackDeps = {
  allowAct: () => boolean
  appsAllowed: () => boolean
  checkCapture: (grant: SkybergaGrant) => CaptureAdmission
  checkDraft: (
    target: StepWindow,
    draft: DraftCheck,
    keys: string | undefined,
    signal: AbortSignal,
  ) => Promise<boolean>
  /** Aborts when this grant is paused, replaced or ended. */
  signalFor: (grant: SkybergaGrant) => AbortSignal | null
}

export function createReadBack(deps: ReadBackDeps) {
  async function matchesDraft(
    step: WorkStep,
    grant: SkybergaGrant,
    signal: AbortSignal,
    place: Place,
  ) {
    const live = deps.signalFor(grant)

    if (!live || !place.draft || !deps.allowAct() || !deps.appsAllowed()) return false
    const either = AbortSignal.any([live, signal])
    const here = () => {
      const now = deps.checkCapture(grant)

      return !either.aborted && now.kind === 'allowed' && sameSurface(now.surface, place.window)
    }

    if (!here()) return false
    const keys = step.direct?.action === 'keys' ? step.direct.keys : undefined
    const matches = await deps
      .checkDraft(place.window, place.draft, keys, either)
      .catch(() => false)

    return matches && here()
  }

  return {
    matchesDraft,
    /** A sight that can also read fields back, only under the grant that wrote them. */
    holding(sight: Sight, grant: SkybergaGrant, signal: AbortSignal) {
      sight.holds = async (fields, generation) => {
        if (generation !== grant.generation) return false
        for (const field of fields) {
          const draft = sight.draft?.(field)
          const place = { window: sight.window, content: null, draft }

          if (!draft || !(await matchesDraft(field, grant, signal, place))) return false
        }

        return true
      }

      return sight
    },
  }
}
