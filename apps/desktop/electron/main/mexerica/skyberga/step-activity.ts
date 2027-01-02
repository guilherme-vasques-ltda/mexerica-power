// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { directLine } from '../../skyberga/live/live-step-copy.ts'
import { aimedAt } from './aim.ts'
import { amountIn, forBar } from './amount.ts'
import { noticeQuestion } from './click-question.ts'
import { shownName } from './approve-step.ts'
import { targetIn } from './label-ending.ts'
import { everyone } from './addressed.ts'
import { books } from './booking-labels.ts'
import { isHour } from './form-buttons.ts'
import { confirmReason } from './confirm-policy.ts'
import { paysNow } from './pay-labels.ts'
import { returns } from './work-step.ts'
import type { LiveStepLine } from '../../skyberga/live/live-step-copy.ts'
import type { HoldFor } from './hold.ts'
import type { Sight } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

/** The item a click just selected. Null once anything else may have moved the selection. */
export const pickedBy = ({ step, selector }: WorkStep): WorkStep['selector'] =>
  step?.action === 'click' &&
  !step.args.to &&
  /^AX(?:Image|Cell|Row|TextField|StaticText)$/u.test(selector?.role ?? '')
    ? selector
    : null

export type Seen = { windowTitle?: string | null; bundleId?: string; site?: string | null }

/** A button that books or orders, where a payment is made: it pays. */
const booksAndPays = (label: string, { windowTitle, bundleId, site }: Seen = {}) =>
  books(label) && confirmReason({ windowTitle, bundleId, url: site }) === 'payment'

type Around = {
  window?: Seen
  picked?: string | null
  checkout?: Sight['checkout']
  /** The text of a message was written there. */
  body?: boolean
  /** Everyone a message there was written to, or only those surely so. */
  people?: (sure: boolean) => readonly string[]
}

/**
 * What sends the form of a page that asks for a card, and not a message written there to someone. A
 * button whose own name says what goes, as "Send code", is the form only when the Bot says so. One
 * that does not say what it does, as "Next", is asked by its name.
 */
function sendsForm({ mark, direct, aim, recipient }: WorkStep, body = false) {
  if (aim?.unsaid) return false
  if (mark?.what === 'form') return true
  if (recipient && body) return false

  return returns(direct) || (!!aim && (!aim.ends || !/\s/u.test(aim.name.trim())))
}

/**
 * What the question before this step says. Its target is read on the screen: what the Bot says is
 * only who a message goes to, which the window already had to show.
 */
export function questionOf(step: WorkStep, around: Around = {}): HoldFor {
  const { window, picked, checkout, body, people } = around
  const { ends, mark, selector, said, aim } = step
  const what = mark?.what ?? 'other'
  const label = aim?.name ?? selector?.redactedLabel ?? ''

  if (ends === 'approve') return { kind: 'approve', what, to: shownName(step) || null }
  const notice = aim && noticeQuestion(aim)

  if (notice) return notice
  const host = window?.site && new URL(window.site).hostname

  const charges = !!checkout && sendsForm(step, body)
  const named = aim?.charges || paysNow(label, false) || booksAndPays(label, window)

  if (ends === 'send' && (charges || named)) {
    const amount = amountIn(label) ?? (named ? aim?.beside : checkout?.total)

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
  // One surely written to makes it a message: then nobody is left out.
  const written = body && people?.(true).length ? people(false) : []

  // Its name is all that is known of it, and the address alone would not say which button it is.
  if (what === 'form' && host && aim?.unsaid && !written.length && !isHour(label))
    return { kind: 'send', what, to: forBar(`${label} · ${host}`) ?? forBar(label) }
  if (what === 'form' && host && isHour(label))
    return {
      kind: 'send',
      what,
      to: forBar([label, aim?.beside ?? host].join(' · ')) ?? forBar(label),
    }
  if (what === 'form' && host)
    return { kind: 'send', what, to: everyone(null, written) ?? forBar(host) }
  const to = step.under === undefined ? said.to : null

  return {
    kind: 'send',
    what,
    to: everyone(
      forBar(targetIn(label)) ?? forBar(to as string | undefined) ?? forBar(mark?.to),
      people?.(false) ?? [],
    ),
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
