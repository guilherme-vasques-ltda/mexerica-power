// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { directLine } from '../../skyberga/live/live-step-copy.ts'
import { isBarDestination } from '../../../../../../packages/skyberga/src/bar.ts'
import { shownName } from './approve-step.ts'
import { targetIn } from './label-ending.ts'
import { paysNow } from './pay-labels.ts'
import type { LiveStepLine } from '../../skyberga/live/live-step-copy.ts'
import type { HoldFor } from './hold.ts'
import type { StepWindow } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

const named = (value: string | null | undefined) => (isBarDestination(value) ? value.trim() : null)

/** The item a click just selected. Null once anything else may have moved the selection. */
export const pickedBy = ({ step, selector }: WorkStep): string | null =>
  step?.action === 'click' &&
  !step.args.to &&
  /^AX(?:Image|Cell|Row|TextField|StaticText)$/u.test(selector?.role ?? '')
    ? (selector?.redactedLabel ?? null)
    : null

/** `asked`: the person's own last request was to pay. */
type Around = { window?: StepWindow; picked?: string | null; asked?: boolean }

/** What the question before this step says. */
export function questionOf(step: WorkStep, { window, picked, asked = true }: Around = {}): HoldFor {
  const { ends, mark, selector, said } = step
  const what = mark?.what ?? 'other'
  const label = selector?.redactedLabel ?? ''
  // Of a key on a button, only the screen says what it is.
  const told = step.under === undefined ? named(said.to as string | undefined) : named(mark?.to)

  if (ends === 'approve') return { kind: 'approve', what, to: shownName(step) || null }
  const pays = paysNow(label, false)
  const host = window?.site && new URL(window.site).hostname
  /** What the screen itself says of a payment: the button, and the site it is on. */
  const seen = named([amountIn(label), host].filter(Boolean).join(' · ')) ?? amountIn(label)

  if (ends === 'delete' && !pays) {
    // In Finder it deletes what is selected, whatever the Bot says that is.
    const sure = !!selector || window?.bundleId !== 'com.apple.finder'

    return {
      kind: 'delete',
      what,
      to:
        (step.under === undefined && named(picked)) ||
        (sure ? (told ?? named(targetIn(label))) : null),
    }
  }
  // Only to who asked to pay does the Bot say how much: otherwise the button alone says it.
  if (pays) return { kind: 'pay', what, to: (asked && paidBy(label, told)) || seen }
  const site = what === 'form' && window?.site

  return {
    kind: 'send',
    what,
    to: site ? named(new URL(site).hostname) : (told ?? named(targetIn(label)) ?? named(mark?.to)),
  }
}

/** The first amount and the currency signs: later numbers could be joined into another amount. */
const sum = (text: string) =>
  [/\p{Nd}(?:[.,]?\p{Nd})*/u.exec(text)?.[0], ...(text.match(/\p{Sc}/gu) ?? [])].join(' ')

/** What the Bot says is paid, unless the button itself says another amount. */
function paidBy(label: string, told: string | null) {
  const amount = amountIn(label)

  return amount && (!told || sum(told) !== sum(amount)) ? amount : told
}

/** A button that says how much, as in "Pay $50". */
export const amountIn = (label: string) => (/\p{Nd}/u.test(label) ? named(label) : null)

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
