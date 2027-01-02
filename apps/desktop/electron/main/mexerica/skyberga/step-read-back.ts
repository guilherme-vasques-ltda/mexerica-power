// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Reads fields back, to prove that they still show what was written there, with their window in
// front. Only fingerprints of the texts are compared. The message of a send is read for its question.
import { NOT_READ, readFieldsShown, readShown } from './message-text.ts'
import { formMessage } from './one-field.ts'
import { isBody } from './recipient.ts'
import { sameSurface } from './safety-gate.ts'

import type { MessageDeps, MessageShown } from './message-text.ts'
import type { OneField } from './one-field.ts'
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
  /** Whether the helper of this computer reads fields back at all. */
  readsBack: boolean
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

  /**
   * What a send takes, for its question. A form has many fields, so none of them is shown, unless
   * only one was written (`form`): then each is read, and the question shows all of it.
   */
  async function message(
    step: WorkStep,
    grant: SkybergaGrant,
    signal: AbortSignal,
    place: Place | null,
    /** The step before it: the cursor is still where that one wrote. */
    before?: WorkStep,
    form?: OneField | null,
  ): Promise<MessageShown> {
    const live = deps.signalFor(grant)

    if (step.ends !== 'send' || !live || !place) return NOT_READ
    if ((step.mark?.what === 'form' && !form) || !deps.allowAct() || !deps.appsAllowed())
      return NOT_READ
    const key = step.direct?.action === 'keys' && step.under === undefined
    const wrote = before?.step?.action === 'type_text' && isBody(before)
    const either = AbortSignal.any([live, signal])
    const read = (byCursor: boolean, draft?: DraftCheck | null) => {
      const from = { byCursor, tab: place.tab, ...(draft && { draft }) }

      return readShown(deps, grant, place.window, from, either)
    }

    if (!form) {
      const reads = deps.readsBack && process.platform !== 'win32' ? place.reads : undefined
      const shown = await read(key || wrote || !!reads, place.draft)

      // Nobody else would say that it was not read, or that it may not be the text of the message.
      if (reads && !shown.mark) return { mark: null, partial: true }

      return reads === 'quiet' ? { ...shown, message: undefined } : shown
    }
    const { others } = form.shown

    if (!others.length) return formMessage(form.shown, [await read(false, form.draft)])
    const drafts = [form.draft, ...others.map(({ draft }) => draft)]

    return formMessage(form.shown, await readFieldsShown(deps, grant, place.window, drafts, either))
  }

  return {
    matchesDraft,
    message,
    /** A sight that can also read fields back, only under the grant that wrote them. */
    holding(sight: Sight, grant: SkybergaGrant, signal: AbortSignal) {
      sight.holds = async (fields, generation) => {
        if (generation !== undefined && generation !== grant.generation) return false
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
