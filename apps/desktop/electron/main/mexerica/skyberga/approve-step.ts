// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// In a saved request, what answers in the name of the person waits for a yes that shows the control
// as it is named now.
import { approves, asksToApprove } from '../../../../shared/mexerica/skyberga-saved/approves.ts'

import { aimKey } from './aim.ts'
import { careOf } from './careful-labels.ts'
import { mayPay, sendsForm } from './form-buttons.ts'
import { redactAxLabel, standsIn } from './decision-client.ts'
import { endingOfButton, endingOfLabel, targetIn } from './label-ending.ts'
import { menuPath } from './live-keys.ts'
import { namesOf } from './beside.ts'
import { norm } from './named-alike.ts'
import { sameDeletion } from './notice-deletes.ts'
import { paysNow } from './pay-labels.ts'
import { isBrowser } from './recipient.ts'
import { redactKeepingReceipt } from './receipt-number.ts'
import { watchFor } from './step-evidence.ts'
import { keptTab } from './step-tab.ts'
import { returns } from './work-step.ts'

import type { AxFacts } from './confirm-policy.ts'
import type { Ending } from './label-ending.ts'
import type { Sight, StepWindow } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

const COUNT = /[([（［]\p{Nd}{1,6}\+?[)\]）］]$/u

export const counts = (label: string) => COUNT.test(label.trimEnd())
/** A name without the number of things waiting there. */
export const bareName = (label: string) => norm(label.trimEnd().replace(COUNT, ''))

const namesIn = (step: WorkStep) =>
  step.direct?.action === 'menu' ? [menuPath(step.direct.menu).at(-1) ?? ''] : namesOf(step)

/** The name of what this answers in the name of the person, or null when it answers nothing. */
export function approvalOf(planned: WorkStep): string | null {
  const { step, direct, ends } = planned
  const action = direct
    ? direct.action
    : step.action === 'click' && !step.args.to && step.args.button !== 'right'
      ? 'click'
      : ''

  const name = namesIn(planned).find((name) => asksToApprove({ action, label: name, menu: name }))

  return ends || name === undefined ? null : bareName(name)
}

/** Once marked, a step keeps the name it was saved with: it counts as the same one. */
export function asApproval(step: WorkStep): WorkStep {
  const { direct } = step

  if (direct?.action === 'keys' && PRESSES.test(direct.keys)) return { ...step, presses: true }
  const name = approvalOf(step)

  return name === null ? step : { ...step, ends: 'approve', approves: name }
}

const PRESSES = /^(?:return|enter|space)$/iu
/** A key that presses what has the cursor. */
export const pressesKey = ({ direct }: WorkStep) =>
  direct?.action === 'keys' && PRESSES.test(direct.keys)

/** The names of the button this presses: one that answers, sends, pays or deletes. */
export const pressedNames = (step: WorkStep) =>
  (step.selector && step.ends) || approvalOf(step) !== null ? namesIn(step).map(bareName) : []

/**
 * The names of the control a key would press, when it answers, sends, pays or deletes. Null when
 * the key presses and the app did not say where the cursor is.
 */
export const namesUnder = ({ direct }: WorkStep, focus: () => AxFacts | null | undefined) => {
  if (direct?.action !== 'keys' || !PRESSES.test(direct.keys)) return []
  const at = focus()

  if (!at) return null
  // In a field the key writes or sends the text, which has rules of its own.
  if (/^AX(?:TextField|TextArea|ComboBox)$/u.test(at.role ?? '')) return []

  return [at.label, at.title, at.description]
    .filter((name) => name && (approves(name) || endingOfLabel(name, at.role) !== null))
    .flatMap((name) => bareName(name ?? '') || [])
}

/** Whether a key would answer, send, pay or delete through the control with the cursor. */
export function pressesAnswer(step: WorkStep, focus: AxFacts | null | undefined) {
  if (!step.presses || !focus) return false

  return [focus.label, focus.title, focus.description].some(
    (name) => !!name && (approves(name) || endingOfLabel(name, focus.role) !== null),
  )
}

/**
 * The step by the whole name on the screen. Null when it is not there, when there are two, also
 * further down than the AI is shown, or when the rest of the name sends, pays or deletes.
 */
export function namedNow(step: WorkStep, { screen, named }: Sight): WorkStep | null {
  const { selector } = step

  if (!selector) return step
  const wanted = norm(selector.redactedLabel)
  const stands = standsIn(wanted)
  const names = screen.cut ? [] : (named?.(selector.role) ?? [])
  const exact = names.filter((name) => norm(name) === wanted)
  const found = exact.length ? exact : names.filter((name) => stands(norm(name)))
  const [name] = found

  return name &&
    found.length === 1 &&
    !endingOfLabel(name, selector.role) &&
    redactKeepingReceipt(name, '') === name
    ? { ...step, selector: { ...selector, redactedLabel: name } }
    : null
}

/** Whether this is still the window and the site where the password was typed. */
export const landsOn = ({ lands }: WorkStep, { window, tab }: Sight) =>
  !lands ||
  (lands.appPid === window.appPid &&
    lands.windowId === window.windowId &&
    (!lands.at || lands.at.window.identity === window.identity) &&
    (!lands.at || keptTab(window, lands.at.tab, tab)) &&
    lands.site === (window.site ?? undefined))

/** A page may take this long to show it. */
const APPEAR = { watchMs: 6000, pollMs: 250 }

/** The screen once it shows the step by its name, or as it was last seen. */
export async function sightNaming(
  step: WorkStep,
  look: () => Promise<Sight | null>,
  paused: () => boolean,
  signal: AbortSignal,
  once: boolean,
): Promise<Sight | null> {
  let sight: Sight | null = null

  await watchFor(
    async () => {
      sight = await look()

      return paused() || (sight && namedNow(step, sight)) ? true : null
    },
    signal,
    once ? { ...APPEAR, watchMs: 0 } : APPEAR,
  )

  return sight
}

/** For the question, which has room for 60 characters: how it begins, and the number at its end. */
export function shownName(step: WorkStep): string {
  const name = namesIn(step)[0]!
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ')
    .trim()
  const all = Array.from(name)

  return all.length <= 60 ? name : `${all.slice(0, 40).join('')}…${all.slice(-19).join('')}`
}

/**
 * The same key, now one that sends or deletes, when the button with the cursor does. Also when the
 * Bot said that the key does another thing. With text written and not sent yet, any button may be
 * the one that sends it, and the Bot never named it.
 */
export function keyThatEnds(
  step: WorkStep,
  at: AxFacts | null | undefined,
  { written = false, page = false } = {},
): WorkStep | null {
  const { direct } = step

  if (direct?.action !== 'keys' || !PRESSES.test(direct.keys)) return null
  if (!at || step.ends === 'approve') return null
  const says = endingOfButton(at)
  // What the Bot said the key does, on a button that says nothing of it.
  const form = step.mark?.what === 'form' && sendsForm(nameAt(at)) ? 'send' : null
  const marked = step.under === undefined && at.role === 'AXButton' ? (step.ends ?? form) : null
  const ending =
    says ?? (marked ? { ends: marked, name: nameAt(at) } : written ? maySend(at) : null)

  // A payment stops at its own lock.
  if (!ending || paysNow(ending.name, false)) return null
  const { ends, name } = ending
  const under = allNames(at)

  if (step.under === under) return null

  return {
    ...step,
    ends,
    under,
    // This one leaves the computer: the question says the name as it is.
    mark: {
      what: page ? 'form' : 'other',
      to: says ? redacted(targetIn(name)) : redacted(name),
      ends,
    },
  }
}

/** A key marked as a send, on a button of a page: the question names it. Null anywhere else. */
export const buttonOnPage = (step: WorkStep, at: AxFacts | null, window?: StepWindow) =>
  step.under === undefined && window && isBrowser(window.bundleId ?? '')
    ? keyThatEnds({ ...step, ends: null }, at, { written: true, page: true })
    : null

export const nameAt = ({ label, title, description }: AxFacts) =>
  label || title || description || ''

/** Whether the button with the cursor may pay, on a page that asks for a card, or nobody can tell. */
export async function mayPayAt(at: AxFacts | null, look: () => Promise<Sight | null>) {
  if (!at || !mayPay(at.role, nameAt(at))) return false
  const sight = await look()
  const aim = sight?.aim?.(at.role, nameAt(at))

  return aim && aim !== 'many' ? !!aim.charges || !!aim.unsaid : sight?.takesCard !== false
}

/**
 * A key on what may pay, on a page that asks for a card, with what the screen says of it. Null for
 * any other, and `unclear` when the screen does not tell which one it is.
 */
export async function keyThatPays(
  step: WorkStep,
  at: AxFacts | null,
  look: () => Promise<Sight | null>,
): Promise<WorkStep | 'unclear' | null> {
  const ending = at && keyThatEnds(step, at, { written: true, page: true })

  if (!ending) return null
  let sight: Sight | null = null

  const seen = async () => {
    sight = await look()

    return sight
  }

  if (!(await mayPayAt(at, seen))) return null
  const aim = (sight as Sight | null)?.aim?.(at.role, nameAt(at))

  return aim && aim !== 'many' ? { ...ending, aim } : 'unclear'
}

/** Whether a Return writes there, or is for a page: no notice has the cursor then. */
export const writesAt = ({ role }: AxFacts, page: boolean) =>
  role === 'AXTextArea' || (page && /^AX(?:TextField|ComboBox)$/u.test(role))

/**
 * The same key, now one that deletes, when it goes on with a notice that speaks of it. Null for any
 * other, and `unclear` when nobody knows which button it presses: on a Mac a Return presses the
 * main one of the notice, whichever has the cursor.
 */
export function keyInNotice(
  step: WorkStep,
  at: AxFacts | null,
  sight: Sight | null,
): WorkStep | 'unclear' | null {
  if (!sight?.deletes || !pressesKey(step) || step.ends === 'approve' || step.under !== undefined)
    return null
  const main = returns(step.direct)
  const [aim, other] = sight.deletes.buttons.filter(
    ({ role, name }) => main || (at?.role === role && nameAt(at) === name),
  )

  if (!aim || other) return main ? 'unclear' : null
  const to = redacted(sight.deletes.says.replace(/\s+/gu, ' ').slice(0, 60))

  return {
    ...step,
    aim,
    ends: 'delete',
    under: at ? allNames(at) : undefined,
    mark: { what: 'other', to, ends: 'delete' },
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

/** The control to look for on the screen before the question: the one clicked, or under the key. */
export function aimsAt(step: WorkStep, at: AxFacts | null) {
  if (!step.ends || step.ends === 'approve') return null
  if (step.selector && step.step.action === 'click')
    return { role: step.selector.role, label: step.selector.redactedLabel }
  // A Return in a notice presses another button than the one with the cursor.
  if (step.under !== undefined && step.aim) return { role: step.aim.role, label: step.aim.name }

  return step.under !== undefined && at?.role ? { role: at.role, label: nameAt(at) } : null
}

/** A button that does not say it only leaves or goes back. */
function maySend(at: AxFacts): Ending | null {
  const name = nameAt(at)
  const care = careOf(name.normalize('NFKC').toLowerCase())

  return (at.role === 'AXButton' || mayPay(at.role, name)) && !care.undoes && !care.denies
    ? { ends: 'send', name }
    : null
}

const redacted = (name: string | null) => (name && redactAxLabel(name)) || null
const allNames = ({ label, title, description }: AxFacts) =>
  JSON.stringify([label, title, description])

/** Whether the button the yes was given for no longer has the cursor. */
export const leftButton = ({ under }: WorkStep, at: AxFacts | null | undefined) =>
  under !== undefined && (!at || allNames(at) !== under)
