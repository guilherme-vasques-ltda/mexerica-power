// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A long page is read whole only where the app types on it, and any long window where it presses what
// sends, pays or deletes: cut short, a reading does not prove that there is no other button like it.
import { amountsIn } from './amount.ts'
import { ownName } from './beside.ts'
import { books } from './booking-labels.ts'
import { paysNow } from './pay-labels.ts'
import { sameSurface } from './surface-policy.ts'

import type { Aim } from './aim.ts'
import type { Sight, StepWindow } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

/**
 * From the first text on a long page, its window is read whole: what is around a field can only be
 * compared between readings that reach the end. `short` has passed every check against what was
 * shown. The whole reading takes over from it only in the same window, at the same tab and address
 * since nothing was typed meanwhile, with a short read after it that still says what `short` said.
 * A browser that numbers no tabs is left with the short read, as is anything that is not a page,
 * unless the window is read for a button (`anywhere`).
 * With `again`, when only names of Safari's own buttons changed meanwhile, all three readings are
 * made once more.
 */
async function readOn(
  short: Sight,
  read: () => Promise<Sight | null>,
  readWhole: (window: StepWindow | null) => void,
  { again = false, anywhere = false } = {},
) {
  if (!anywhere && (!short.page || !short.tab)) return short
  readWhole(short.window)
  const whole = await read()

  readWhole(null)
  const after = whole && (await read())

  if (!after) return 'unreadable'
  if (
    !sameSurface(whole.window, short.window) ||
    whole.tab !== short.tab ||
    after.tab !== short.tab
  )
    return 'changed'
  if (after.content !== short.content) {
    if (!again || !short.unnamedButtons || after.unnamedButtons !== short.unnamedButtons)
      return 'changed'
    const next = await read()

    if (!next) return 'unreadable'
    if (next.unnamedButtons !== short.unnamedButtons || next.tab !== short.tab) return 'changed'
    if (!sameSurface(next.window, short.window)) return 'changed'

    return readOn(next, read, readWhole, { anywhere })
  }
  readWhole(short.window)

  return whole
}

/** The button of a form goes by what was typed there, which is checked apart. */
const sendsForm = ({ ends, mark }: WorkStep) => ends === 'send' && mark?.what === 'form'

/**
 * Whether it presses a button that sends, pays or deletes, which has to be the only one like it in
 * the whole window. Of the forms, only one that may pay.
 */
function needsEnd(planned: WorkStep) {
  const { ends, step, under, selector } = planned
  const name = ownName(selector?.redactedLabel ?? '')

  return (
    ends !== null &&
    (step?.action === 'click' || under !== undefined) &&
    (!sendsForm(planned) || paysNow(name, false) || books(name))
  )
}

/**
 * Cut short, a reading does not prove that there is no other button like this one, and the question
 * of a payment would leave out how much it is.
 */
export const unproven = (step: WorkStep, { cut, name, row }: Aim, pays: boolean) =>
  !!cut &&
  (!sendsForm(step) ||
    pays ||
    [name, row].some((text) => !!text && amountsIn(text).length > 0))

/** `readOn` for a step about to type on a long page or to press such a button. Any other goes by the reading it has. */
export const wholeFor = async (
  sight: Sight,
  planned: WorkStep,
  read: () => Promise<Sight | null>,
  readWhole: ((window: StepWindow | null) => void) | undefined,
  again: boolean,
): Promise<Sight | 'unreadable' | 'changed'> =>
  readWhole && sight.longer && (planned.step?.action === 'type_text' || needsEnd(planned))
    ? readOn(sight, read, readWhole, { again, anywhere: needsEnd(planned) })
    : sight

/**
 * What a call typed and did not send is checked by the next one, so the long page it leaves is read
 * whole too, as far as a whole read reaches. Without a tab number, or when it changed meanwhile,
 * it is left as it was read.
 */
export async function leftWhole(
  sight: Sight,
  wrote: object | undefined,
  look: () => Promise<Sight | null>,
  readWhole: (window: StepWindow | null) => void,
) {
  if (!wrote || !sight.longer) return sight
  const whole = await readOn(sight, look, readWhole)

  return typeof whole === 'object' ? whole : sight
}

/**
 * What the Bot is told of a long page when it asks to look, or did not find something there: all of
 * it, so that it does not scroll for what is past the start. Where the next step belongs still goes
 * by the short reading.
 */
export async function toldWhole(
  sight: Sight,
  look: () => Promise<Sight | null>,
  readWhole: (window: StepWindow | null) => void,
) {
  if (!sight.longer || !sight.page) return sight
  readWhole(sight.window)
  const whole = await look()

  readWhole(null)

  return whole && sameSurface(whole.window, sight.window) && whole.tab === sight.tab ? whole : sight
}
