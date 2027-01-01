// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { directLine } from '../../skyberga/live/live-step-copy.ts'
import { aimedAt } from './aim.ts'
import { amountIn, forBar } from './amount.ts'
import { shownName } from './approve-step.ts'
import { targetIn } from './label-ending.ts'
import { paysNow } from './pay-labels.ts'
import type { LiveStepLine } from '../../skyberga/live/live-step-copy.ts'
import type { HoldFor } from './hold.ts'
import type { StepWindow } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

/** The item a click just selected. Null once anything else may have moved the selection. */
export const pickedBy = ({ step, selector }: WorkStep): WorkStep['selector'] =>
  step?.action === 'click' &&
  !step.args.to &&
  /^AX(?:Image|Cell|Row|TextField|StaticText)$/u.test(selector?.role ?? '')
    ? selector
    : null

type Around = { window?: StepWindow; picked?: string | null }

/**
 * What the question before this step says. Its target is read on the screen: what the Bot says is
 * only who a message goes to, which the window already had to show.
 */
export function questionOf(step: WorkStep, { window, picked }: Around = {}): HoldFor {
  const { ends, mark, selector, said, aim } = step
  const what = mark?.what ?? 'other'
  const label = aim?.name ?? selector?.redactedLabel ?? ''

  if (ends === 'approve') return { kind: 'approve', what, to: shownName(step) || null }
  const host = window?.site && new URL(window.site).hostname

  if (paysNow(label, false)) {
    const amount = amountIn(label) ?? aim?.beside

    return {
      kind: 'pay',
      what,
      to: forBar([amount, host].filter(Boolean).join(' · ')) ?? forBar(amount),
    }
  }
  if (ends === 'delete') {
    const dragged = step.step?.action === 'click' && !!step.step.args.to
    const on = dragged ? aim?.name : (aimedAt(aim) ?? (aim?.ends ? null : aim?.name))

    return { kind: 'delete', what, to: forBar(on) ?? forBar(targetIn(label)) ?? forBar(picked) }
  }
  if (what === 'form' && host) return { kind: 'send', what, to: forBar(host) }
  const to = step.under === undefined ? said.to : null

  return {
    kind: 'send',
    what,
    to: forBar(targetIn(label)) ?? forBar(to as string | undefined) ?? forBar(mark?.to),
  }
}

export function activityOf(next?: WorkStep): LiveStepLine {
  if (!next) return { kind: 'doing', doing: 'check', label: '' }
  if (next.direct) return directLine(next.direct)
  const { action } = next.step

  return {
    kind: 'doing',
    doing:
      action === 'type_text'
        ? 'type'
        : action === 'click' && next.step.args.button === 'right'
          ? 'right_click'
          : action,
    label: action === 'type_text' ? '' : next.selector.redactedLabel,
  }
}
