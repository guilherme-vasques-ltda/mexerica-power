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
 */
async function readOn(
  short: Sight,
  read: () => Promise<Sight | null>,
  readWhole: (window: StepWindow | null) => void,
) {
  if (!short.page || !short.tab) return short
  readWhole(short.window)
  const whole = await read()

  readWhole(null)
  const again = whole && (await read())

  if (!again) return 'unreadable'
  if (
    again.content !== short.content ||
    !sameSurface(whole.window, short.window) ||
    whole.tab !== short.tab ||
    again.tab !== short.tab
  )
    return 'changed'
  readWhole(short.window)

  return whole
}

/** `readOn` for a step about to type on a long page. Any other goes by the reading it has. */
export const wholeToType = async (
  sight: Sight,
  { step }: WorkStep,
  read: () => Promise<Sight | null>,
  readWhole: ((window: StepWindow | null) => void) | undefined,
) =>
  readWhole && sight.longer && step?.action === 'type_text' ? readOn(sight, read, readWhole) : sight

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
