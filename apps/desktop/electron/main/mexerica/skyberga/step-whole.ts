// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A long page is read whole only where the app types on it.
import { sameSurface } from './surface-policy.ts'

import type { Sight, StepWindow } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

/**
 * From the first text on a long page, its window is read whole: what is around a field can only be
 * compared between readings that reach the end. `short` has passed every check against what was
 * shown. The whole reading takes over from it only in the same window, at the same tab and address
 * since nothing was typed meanwhile, with a short read after it that still says what `short` said.
 * A browser that numbers no tabs is left with the short read, as is anything that is not a page.
 * With `again`, when only names of Safari's own buttons changed meanwhile, all three readings are
 * made once more.
 */
async function readOn(
  short: Sight,
  read: () => Promise<Sight | null>,
  readWhole: (window: StepWindow | null) => void,
  again = false,
) {
  if (!short.page || !short.tab) return short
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

    return readOn(next, read, readWhole)
  }
  readWhole(short.window)

  return whole
}

/** `readOn` for a step about to type on a long page. Any other goes by the reading it has. */
export const wholeToType = async (
  sight: Sight,
  { step }: WorkStep,
  read: () => Promise<Sight | null>,
  readWhole: ((window: StepWindow | null) => void) | undefined,
  again: boolean,
): Promise<Sight | 'unreadable' | 'changed'> =>
  readWhole && sight.longer && step?.action === 'type_text'
    ? readOn(sight, read, readWhole, again)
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
