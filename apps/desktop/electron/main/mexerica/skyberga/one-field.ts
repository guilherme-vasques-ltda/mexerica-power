// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The form of a page with a single field. A text and a button may be a conversation, so it only
// counts with an option chosen beside it, a field that asks for one thing and a button that hands
// nothing to anyone. Its question shows all of it, as the page has it at that moment.
import { isShownMessage } from '../../../../../../packages/skyberga/src/bar.ts'
import { asksDatum, handsOver } from './form-names.ts'
import { addresses, hasBody, afterStep, isBody, isField } from './recipient.ts'
import { sameSurface } from './safety-gate.ts'
import { textFingerprint } from './step-draft.ts'
import { isPick, sameTab, staysInForm } from './step-tab.ts'
import { opens } from './work-step.ts'

import type { MessageShown } from './message-text.ts'
import type { FormShown } from './page-form.ts'
import type { Drafts } from './recipient.ts'
import type { DraftCheck } from './step-draft.ts'
import type { Wrote } from './step-tab.ts'
import type { Sight } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

/** More than the question shows whole: a longer one is refused, never shown in part. */
export const FORM_MAX = 200

/** A line break of any kind: a name with one would show part of itself as a line of its own. */
const BREAK = /[\n\u2028\u2029]/u

/** The field to read for the question, and what the page showed of the rest. */
export type OneField = { draft: DraftCheck; shown: FormShown }

const sameControl = (a: WorkStep, b: WorkStep) =>
  a.selector?.role === b.selector?.role && a.selector?.redactedLabel === b.selector?.redactedLabel

/** The steps of this call since it last sent something or opened another place. */
function since(steps: readonly WorkStep[], index: number) {
  const before = steps.slice(0, index)
  const from = before.findLastIndex((step) => step.ends || opens(step)) + 1

  return { steps: before.slice(from), whole: from === 0 }
}

/** What the calls before this one left: the text they wrote, and the options pressed before it. */
type Left = { wrote?: Wrote; picks?: readonly WorkStep[] } | null

/** The options pressed in this call and the ones before it: `late`, after a text was written. */
function picksOf(shown: Left, steps: readonly WorkStep[], index: number) {
  const now = since(steps, index)
  const left = now.whole ? shown : null
  const typed = now.steps.findIndex(({ step }) => step?.action === 'type_text')
  const first = left?.wrote ? 0 : typed < 0 ? now.steps.length : typed

  return {
    early: [...(left?.picks ?? []), ...now.steps.slice(0, first).filter(isPick)],
    late: [...(left?.wrote?.picks ?? []), ...now.steps.slice(first).filter(isPick)],
  }
}

/**
 * Whether something pressed after the text is not an option of this page: a tab, or what the page
 * as it was read does not tell from one. What is in front may no longer be what the text was
 * written for, so no form goes, of one field or of many. A box that was unticked is still a box.
 */
export const strayed = (shown: Left, sight: Sight, steps: readonly WorkStep[], index: number) =>
  picksOf(shown, steps, index).late.some((pick) => typeof sight.option?.(pick) !== 'boolean')

/** What earlier calls wrote in this very page, when nothing says it may have changed since. */
function kept(shown: Left, sight: Sight) {
  const wrote = shown?.wrote

  return wrote?.window &&
    !wrote.paused &&
    wrote.window.site === sight.window.site &&
    sameSurface(wrote.window, sight.window) &&
    sameTab(wrote.tab, sight.tab)
    ? wrote
    : null
}

/**
 * Whether a send that was refused is the button of a form on a page where a single field holds a
 * text: the form the rule below is for, which no other try sends.
 */
export function alone(sight: Sight, steps: readonly WorkStep[], index: number) {
  const end = steps.findIndex((step, at) => at >= index && step.step?.action !== 'type_text')
  const send = steps[end]
  const form = send?.ends === 'send' && send.mark?.what === 'form' && !send.recipient

  return form && sight.page && sight.texts?.(steps.slice(index, end)) === 1
}

/**
 * Whether the button at `index`, or the one right after the typing that starts there, sends the
 * form of one field: one text typed on this page, by this call or the ones before it, and nothing
 * done since but choosing options, scrolling or sending a notice away. Null when anything is
 * missing or in doubt, and the send is refused as before. Before its text is typed, the field is
 * not read: it is when the button comes.
 */
export async function oneField(
  shown: Left,
  sight: Sight,
  steps: readonly WorkStep[],
  index: number,
  drafts: Drafts,
): Promise<OneField | null> {
  const end = steps.findIndex((step, at) => at >= index && step.step?.action !== 'type_text')
  const send = steps[end]
  const now = since(steps, end)
  const wrote = now.whole ? kept(shown, sight) : null
  const typed = now.steps.filter(({ step }) => step?.action === 'type_text')
  const fields = [...(wrote?.fields ?? []), ...typed]
  const field = fields.at(-1)

  if (
    !send ||
    send.ends !== 'send' ||
    send.mark?.what !== 'form' ||
    send.recipient ||
    send.under !== undefined ||
    send.step?.action !== 'click' ||
    send.step.args.to ||
    send.step.args.button === 'right' ||
    !sight.page ||
    !sight.window.site ||
    !field ||
    !fields.every((one) => sameControl(one, field)) ||
    !now.steps.every((step) => step.step?.action === 'type_text' || staysInForm(step)) ||
    (shown?.wrote && now.whole && !wrote) ||
    !isField(field, sight.own) ||
    isBody(field) ||
    hasBody(steps.slice(0, end).reduce(afterStep, drafts))
  )
    return null
  const { early, late } = picksOf(shown, steps, end)
  // A tab pressed before the text only brought the form up, and so did a choice given up for another.
  const picks = [...early.filter((pick) => sight.option?.(pick) !== 'tab'), ...late].filter(
    (pick, at, all) => all.findIndex((one) => sameControl(one, pick)) === at,
  )
  const form = sight.oneField?.(field, picks, send)
  const draft = sight.draft?.(field)

  if (!form || !draft || !asksDatum(form.field) || addresses(form.field)) return null
  if (handsOver(form.button)) return null
  // Under the grant that wrote it: a pause since leaves what the person may have changed.
  if (end === index && !(await sight.holds?.([field], wrote?.generation))) return null

  return { draft, shown: form }
}

/**
 * What the question of such a form shows: the field with the text read from it, the options
 * chosen, the boxes ticked and the button. Always these four lines, one of them empty when the page
 * has none of it, so that the bar can say what each one is. `mark` is for all of it, and null when
 * it cannot be shown whole, as when the field also holds something that is not text, or when the
 * text or a name breaks the line, which would leave no telling what each line is.
 */
export function formMessage(
  { field, options, ticked, button }: FormShown,
  read: MessageShown,
): MessageShown {
  const text = read.message

  if (typeof text !== 'string' || read.mark === null || read.partial) return { mark: null }
  const lines = [`${field}: ${text}`, options.join(' · '), ticked.join(' · '), button]
  const message = lines.join('\n')

  if (lines.some((line) => BREAK.test(line))) return { mark: null }
  if (Array.from(message).length > FORM_MAX || !isShownMessage(message)) return { mark: null }
  const all = [field, read.mark, options, ticked, button]

  return { message, mark: textFingerprint(JSON.stringify(all)) }
}
