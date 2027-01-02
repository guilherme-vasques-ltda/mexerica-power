// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A form in which a single field was written. A text and a button may be a conversation, so it only
// counts with an option chosen beside it, also from a list, or with another field that asks for one
// thing and already has it, as in a record being corrected. The field written asks for one thing too,
// and the button hands nothing to anyone. Its question shows all of it, as the page has it at that
// moment.
import { isShownMessage } from '../../../../../../packages/skyberga/src/bar.ts'
import { asksDatum, concernsSomeone, handsOver } from './form-names.ts'
import { choicesIn, pressesOnly } from './list-choice.ts'
import { addresses, hasBody, afterStep, isBody, isField } from './recipient.ts'
import { sameSurface } from './safety-gate.ts'
import { textFingerprint } from './step-draft.ts'
import { chooses, isPick, sameTab, staysInForm } from './step-tab.ts'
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

/** It puts the cursor in the field, or marks what is there for the text that takes its place. */
const readies = (step: WorkStep, field: WorkStep) =>
  (pressesOnly(step) && sameControl(step, field)) ||
  (step.direct?.action === 'keys' && /^(?:cmd|ctrl)\+a$/u.test(step.direct.keys))

/** The steps of this call since it last sent something or opened another place. */
function since(steps: readonly WorkStep[], index: number) {
  const before = steps.slice(0, index)
  const from = before.findLastIndex((step) => step.ends || opens(step)) + 1

  return { steps: before.slice(from), whole: from === 0 }
}

/** What the calls before this one left: the text they wrote, and the options pressed before it. */
type Left = { wrote?: Wrote; picks?: readonly WorkStep[] } | null

/** The last thing chosen by the calls before this one, when nothing was written after it. */
const lastPick = (left: Left) => (left?.wrote ?? left)?.picks?.at(-1)

/** What was taken from a list right before this step, which the page shows in it a moment later. */
export const justTaken = (shown: Left, steps: readonly WorkStep[], index: number) =>
  choicesIn([...((shown?.wrote ?? shown)?.picks ?? []), ...steps.slice(0, index)].slice(-2))?.[0]

/** What was chosen in this call and the ones before it: `late`, after a text was written. */
function picksOf(shown: Left, steps: readonly WorkStep[], index: number) {
  const now = since(steps, index)
  const left = now.whole ? shown : null
  const picked = (step: WorkStep, at: number) =>
    chooses(step, at ? now.steps[at - 1] : lastPick(left))
  const typed = now.steps.findIndex(({ step }) => step?.action === 'type_text')
  const first = left?.wrote ? 0 : typed < 0 ? now.steps.length : typed

  return {
    early: [
      ...(left?.picks ?? []),
      ...now.steps.filter((step, at) => at < first && picked(step, at)),
    ],
    late: [
      ...(left?.wrote?.picks ?? []),
      ...now.steps.filter((step, at) => at >= first && picked(step, at)),
    ],
  }
}

/**
 * Whether something pressed after the text is not an option of this page: a tab, or what the page
 * as it was read does not tell from one. What is in front may no longer be what the text was
 * written for, so no form goes, of one field or of many. A box that was unticked is still a box.
 */
export const strayed = (shown: Left, sight: Sight, steps: readonly WorkStep[], index: number) =>
  picksOf(shown, steps, index)
    .late.filter(isPick)
    .some((pick) => typeof sight.option?.(pick) !== 'boolean')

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
 * Whether the page shows that it is a form, and not a box for a message: an option was chosen in it,
 * or another of its fields asks for one thing and has it. A list nobody chose from proves nothing.
 * None of them may hold a message, or say who one is for or who is let in. On Windows nothing reads
 * the other fields and the lists for the question, so they prove nothing.
 */
function provesForm({ others, lists }: FormShown, picked: boolean) {
  const named = [...others, ...lists]

  if (named.some(({ name }) => concernsSomeone(name) || addresses(name))) return false
  if (named.length && process.platform === 'win32') return false

  return picked || others.some(({ name }) => asksDatum(name))
}

/**
 * Whether the button at `index`, or the one right after the typing that starts there, sends a form
 * with one text typed on this page, by this call or the ones before it, and nothing else done but
 * going to its field, choosing options, scrolling or sending a notice away. Null when anything is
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
    !now.steps.every(
      (step, at, all) =>
        step.step?.action === 'type_text' ||
        staysInForm(step, at ? all[at - 1] : now.whole ? lastPick(shown) : undefined) ||
        readies(step, field),
    ) ||
    (shown?.wrote && now.whole && !wrote) ||
    !isField(field, sight.own) ||
    isBody(field) ||
    hasBody(steps.slice(0, end).reduce(afterStep, drafts))
  )
    return null
  const { early, late } = picksOf(shown, steps, end)
  // A tab pressed before the text only brought the form up, and so did a choice given up for another.
  const picks = [...early.filter((pick) => sight.option?.(pick) !== 'tab'), ...late]
    .filter(isPick)
    .filter((pick, at, all) => all.findIndex((one) => sameControl(one, pick)) === at)
  const choices = choicesIn([...early, ...late])
  const form = choices && sight.oneField?.(field, picks, send, choices)
  const draft = sight.draft?.(field)

  if (!form || !draft || !asksDatum(form.field) || addresses(form.field)) return null
  if (handsOver(form.button) || !provesForm(form, picks.length + choices.length > 0)) return null
  // Under the grant that wrote it: a pause since leaves what the person may have changed.
  if (end === index && !(await sight.holds?.([field], wrote?.generation))) return null

  return { draft, shown: form }
}

/**
 * What the question of such a form shows: each field with the text `read` from it, the one written
 * first, each list with what it has chosen, the options chosen, the boxes ticked and the button. The
 * last three always have their line, empty when the page has none of it, so that the bar can say what
 * each one is. `mark` is for all of it, and null when it cannot be shown whole, as when a field also
 * holds something that is not text, or when a text or a name breaks the line, which would leave no
 * telling what each line is.
 */
export function formMessage(
  { field, others, lists, options, ticked, button }: FormShown,
  read: readonly MessageShown[],
): MessageShown {
  const fields = [field, ...others.map(({ name }) => name)]

  if (read.length !== fields.length) return { mark: null }
  if (read.some(({ message, mark, partial }) => typeof message !== 'string' || !mark || partial))
    return { mark: null }
  const lines = [
    ...fields.map((name, at) => `${name}: ${read[at]!.message!}`),
    ...lists.map(({ name, chosen }) => `${name}: ${chosen}`),
    options.join(' · '),
    ticked.join(' · '),
    button,
  ]
  const message = lines.join('\n')

  if (lines.some((line) => BREAK.test(line))) return { mark: null }
  if (Array.from(message).length > FORM_MAX || !isShownMessage(message)) return { mark: null }
  const all = [fields, read.map(({ mark }) => mark), lists, options, ticked, button]

  return { message, mark: textFingerprint(JSON.stringify(all)) }
}
