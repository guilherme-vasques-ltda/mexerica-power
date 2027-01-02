// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A press that answers a notice that speaks of deleting: by a key, or right after the yes to it.
import { aimKey } from './aim.ts'
import { allNames, nameAt, pressesKey, redacted } from './approve-step.ts'
import { sameDeletion } from './notice-deletes.ts'
import { returns } from './work-step.ts'

import type { AxFacts } from './confirm-policy.ts'
import type { Sight } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

/** Whether a Return writes there, or is for a page: no notice has the cursor then. */
export const writesAt = ({ role }: AxFacts, page: boolean) =>
  role === 'AXTextArea' || (page && /^AX(?:TextField|ComboBox)$/u.test(role))

/**
 * The same key, now one that deletes, when it goes on with a notice that speaks of it. Null for any
 * other, and with no step when nobody knows which button it presses: on a Mac a Return presses the
 * main one of the notice, whichever has the cursor.
 */
export function keyInNotice(
  step: WorkStep,
  at: AxFacts | null,
  sight: Sight | null,
): { step: WorkStep | null } | null {
  if (!sight?.deletes || !pressesKey(step) || step.ends === 'approve' || step.under !== undefined)
    return null
  const main = returns(step.direct)
  const [aim, other] = sight.deletes.buttons.filter(
    ({ role, name }) => main || (at?.role === role && nameAt(at) === name),
  )

  if (!aim || other) return main ? { step: null } : null
  const to = redacted(sight.deletes.says.replace(/\s+/gu, ' ').slice(0, 60))

  const under = at ? allNames(at) : undefined

  return {
    step: { ...step, aim, ends: 'delete', under, mark: { what: 'other', to, ends: 'delete' } },
  }
}

/**
 * The yes that already covers this click: the notice came after one to delete that very thing, and
 * only asks it once more.
 */
export function coveredBy(said: string, { selector, ends }: WorkStep, sight: Sight | null) {
  const aim = ends || !selector ? null : sight?.aim?.(selector.role, selector.redactedLabel)

  return aim && aim !== 'many' && aim.deletes && sameDeletion(said, aim.deletes)
    ? ({ kind: 'approve', aim: aimKey(aim) } as const)
    : null
}
