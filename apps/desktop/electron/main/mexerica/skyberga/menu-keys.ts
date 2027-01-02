// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a key does while a menu of the app is open. The menu takes every key, and the cursor stays
// where it was under it, so only the item marked in the menu says what a Return does.
import { asApproval } from './approve-step.ts'
import { endingOfMenuPath } from './menu-ending.ts'

import type { AxFacts } from './confirm-policy.ts'
import type { WindowInput } from './live-keys.ts'
import type { WorkStep } from './work-step.ts'

/**
 * Return, Enter and Space choose the marked item. Only the key alone is taken as that choice: with
 * Option a menu shows other items, and the one pressed by its name would not be the one chosen.
 */
const CHOOSES = /^(?:return|enter|space)$/iu

/** Keys that only move the mark, or close the menu. */
const MOVES = /^(?:up|down|left|right|home|end|pageup|pagedown|escape)$/iu

/**
 * Whether an input may go with a menu open: a key that only moves the mark or closes the menu, and
 * an item by the names on the way to it. A key that chooses never goes, with any modifier.
 */
export const fitsMenu = (input: WindowInput) =>
  input.action === 'menu' || ('keys' in input && MOVES.test(input.keys))

/**
 * The same key as the choice of the item marked in the open menu, by the names on the way to it:
 * one that deletes or sends when that item does, and that is pressed only while it is still the
 * one marked. Null with no menu open, and when nothing tells which item the key would choose: that
 * key stays as it is, and does not leave with a menu open.
 */
export function keyInMenu(step: WorkStep, cursor: () => AxFacts | null): WorkStep | null {
  const { direct, said } = step

  if (direct?.action !== 'keys' || !CHOOSES.test(direct.keys)) return null
  const menu = cursor()?.menu

  if (!menu) return null
  // What the item says it does comes before what the Bot says of the key.
  const ends =
    endingOfMenuPath(menu) ?? (said.ends === 'send' || said.ends === 'delete' ? said.ends : null)

  const chosen: WorkStep = {
    direct: { action: 'menu', menu, marked: true },
    selector: null,
    step: null,
    said,
    ends,
    recipient: null,
    marked: false,
    mark: ends ? { ends, what: 'other', to: step.mark?.to ?? null } : null,
    keepsGoing: false,
  }

  // In a saved request, what answers in the name of the person waits for a yes with its name.
  return step.presses ? asApproval(chosen) : chosen
}
