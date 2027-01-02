// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A list of a page to choose from takes two steps: one opens it, and the next takes what it offers.
import type { WorkStep } from './work-step.ts'

/** What was taken from a list, by the steps that did it. */
export type Choice = { list: WorkStep; item: WorkStep }

/** It presses a control and does nothing else with it. */
export const pressesOnly = ({ ends, step }: WorkStep) =>
  !ends && step?.action === 'click' && step.args.button !== 'right' && !step.args.to

const presses = (role: string, step?: WorkStep) =>
  !!step && pressesOnly(step) && step.selector?.role === role

/**
 * Whether a step opens a list, or takes an item of the one the step before it opened. An item with
 * no list before it may be of any menu, also of the app.
 */
export const choosesInList = (step: WorkStep, before?: WorkStep) =>
  presses('AXPopUpButton', step) ||
  (presses('AXMenuItem', step) && presses('AXPopUpButton', before))

/** What each list was left with. Null when one was opened and nothing taken from it. */
export function choicesIn(picks: readonly WorkStep[]): Choice[] | null {
  const choices = new Map<string | undefined, Choice>()

  for (const [at, list] of picks.entries()) {
    if (!presses('AXPopUpButton', list)) continue
    const item = picks[at + 1]

    if (!item || !presses('AXMenuItem', item)) return null
    choices.set(list.selector?.redactedLabel, { list, item })
  }

  return [...choices.values()]
}
