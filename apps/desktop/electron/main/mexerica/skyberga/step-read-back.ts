// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Reads fields back, to prove that they still show what was written there, with their window in
// front. Only fingerprints of the texts are compared. The message of a send is read for its question.
import { NOT_READ, readShown } from './message-text.ts'
import { isBody } from './recipient.ts'
import { sameSurface } from './safety-gate.ts'

import type { MessageDeps, MessageShown } from './message-text.ts'
import type { DraftCheck } from './step-draft.ts'
import type { Place } from './step-place.ts'
import type { Sight, StepWindow } from './window-view.ts'
import type { WorkStep } from './work-step.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

export type ReadBackDeps = MessageDeps & {
  allowAct: () => boolean
  appsAllowed: () => boolean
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

    console.log('CONFERE', JSON.stringify(place.draft.bounds), here(), either.aborted, deps.checkCapture(grant).kind)
    if (!here()) return false
    const keys = step.direct?.action === 'keys' ? step.direct.keys : undefined
    const matches = await deps
      .checkDraft(place.window, place.draft, keys, either)
      .catch((e) => (console.log('CONFERE erro', String(e).slice(0, 300)), false))
    console.log('CONFERE fim', matches, here())

    return matches && here()
  }

  /** What a send takes, for its question. A form has many fields, so none of them is shown. */
  async function message(
    step: WorkStep,
    grant: SkybergaGrant,
    signal: AbortSignal,
    place: Place | null,
    /** The step before it: the cursor is still where that one wrote. */
    before?: WorkStep,
  ): Promise<MessageShown> {
    const live = deps.signalFor(grant)

    if (step.ends !== 'send' || step.mark?.what === 'form' || !live || !place) return NOT_READ
    if (!deps.allowAct() || !deps.appsAllowed()) return NOT_READ
    const key = step.direct?.action === 'keys' && step.under === undefined
    const wrote = before?.step?.action === 'type_text' && isBody(before)
    const from = { byCursor: key || wrote, ...(place.draft && { draft: place.draft }) }

    return readShown(deps, grant, place.window, from, AbortSignal.any([live, signal]))
  }

  return {
    matchesDraft,
    message,
    /** A sight that can also read fields back, only under the grant that wrote them. */
    holding(sight: Sight, grant: SkybergaGrant, signal: AbortSignal) {
      sight.holds = async (fields, generation) => {
        console.log('SEGURA', generation, grant.generation, fields.length)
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
