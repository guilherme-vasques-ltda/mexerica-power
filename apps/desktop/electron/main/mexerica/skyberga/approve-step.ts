// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// In a saved request, what answers in the name of the person waits for a yes that shows the control
// as it is named now.
import { asksToApprove } from '../../../../shared/mexerica/skyberga-saved/approves.ts'

import { menuPath } from './live-keys.ts'
import { norm } from './named-alike.ts'

import type { WindowView } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

const COUNT = /[([（［]\p{Nd}{1,6}\+?[)\]）］]$/u

export const counts = (label: string) => COUNT.test(label.trimEnd())
/** A name without the number of things waiting there. */
export const bareName = (label: string) => norm(label.trimEnd().replace(COUNT, ''))

const nameIn = ({ selector, direct }: Pick<WorkStep, 'selector' | 'direct'>) =>
  selector?.redactedLabel ?? (direct?.action === 'menu' ? (menuPath(direct.menu).at(-1) ?? '') : '')

/** The name of what this answers in the name of the person, or null when it answers nothing. */
export function approvalOf({ step, direct, selector, ends }: WorkStep): string | null {
  const name = nameIn({ selector, direct })
  const action = direct
    ? direct.action
    : step.action === 'click' && !step.args.to && step.args.button !== 'right'
      ? 'click'
      : ''

  return !ends && asksToApprove({ action, label: name, menu: name }) ? bareName(name) : null
}

/** Once marked, a step keeps the name it was saved with: it counts as the same one. */
export function asApproval(step: WorkStep): WorkStep {
  const name = approvalOf(step)

  return name === null ? step : { ...step, ends: 'approve', approves: name }
}

/** The step by the whole name on the screen. Null when it is not there, or there are two. */
export function namedNow(step: WorkStep, screen: WindowView): WorkStep | null {
  const { selector } = step

  if (!selector) return step
  const wanted = norm(selector.redactedLabel)
  const same = screen.controls.filter(({ role }) => role === selector.role)
  const exact = same.filter(({ label }) => norm(label) === wanted)
  const found = exact.length ? exact : same.filter(({ label }) => norm(label).includes(wanted))

  return found.length === 1
    ? { ...step, selector: { ...selector, redactedLabel: found[0]!.label } }
    : null
}

/** For the question, which has room for 60 characters: how it begins, and the number at its end. */
export function shownName(step: WorkStep): string {
  const name = nameIn(step)
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ')
    .trim()
  const all = Array.from(name)

  return all.length <= 60 ? name : `${all.slice(0, 40).join('')}…${all.slice(-19).join('')}`
}
