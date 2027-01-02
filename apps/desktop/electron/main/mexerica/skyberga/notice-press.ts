// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A key that answers a notice that speaks of deleting.
import { allNames, nameAt, pressesKey, redacted } from './approve-step.ts'
import { norm } from './named-alike.ts'
import { returns } from './work-step.ts'

import type { AxFacts } from './confirm-policy.ts'
import type { Sight } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

/** Whether a Return writes there, or is for a page: no notice has the cursor then. */
export const writesAt = ({ role }: AxFacts, page: boolean) =>
  role === 'AXTextArea' || (page && /^AX(?:TextField|ComboBox)$/u.test(role))

/**
 * The same key, now one that deletes, when it goes on with a notice that speaks of it. Null for any
 * other, and with no step when nobody knows which button it presses. On a Mac a Return presses the
 * main button of the notice, whichever has the cursor.
 */
export function keyInNotice(
  step: WorkStep,
  at: AxFacts | null,
  sight: Sight | null,
): { step: WorkStep | null } | null {
  if (!sight?.deletes || !pressesKey(step) || step.ends === 'approve' || step.under !== undefined)
    return null
  const { buttons, names, says, alone } = sight.deletes
  const main = returns(step.direct)
  const wanted = norm(main ? (at?.main ?? '') : at?.role === 'AXButton' ? nameAt(at) : '')
  // A main button that this notice does not have is of another window, or goes by another name.
  const told = !main || names.some((name) => norm(name) === wanted)
  const [aim, other] = told ? buttons.filter(({ name }) => norm(name) === wanted) : buttons

  if (!aim) return null
  if (other) return { step: null }
  // Another button, such as the one that saves, may be the main one.
  if (!told && !alone) return null
  const to = redacted(says.replace(/\s+/gu, ' ').slice(0, 60))
  const under = at ? allNames(at) : undefined

  return {
    step: { ...step, aim, ends: 'delete', under, mark: { what: 'other', to, ends: 'delete' } },
  }
}
