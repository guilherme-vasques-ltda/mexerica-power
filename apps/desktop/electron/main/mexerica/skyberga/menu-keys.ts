// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a key does while a menu of the app is open. The menu takes every key, and the cursor stays
// where it was under it, so only the item marked in the menu says what a Return does.
import { isMarkedItem } from './live-keys.ts'
import { endingOfMenuPath } from './menu-ending.ts'

import type { AxFacts } from './confirm-policy.ts'
import type { WindowInput } from './live-keys.ts'
import type { WorkStep } from './work-step.ts'

/** Return, Enter and Space choose the marked item, with Shift, Option or Command too. */
export const choosesItem = (keys: string) => /(?:^|\+)(?:return|enter|space)$/iu.test(keys)

/** Keys that only move the mark, or close the menu. */
const MOVES = /^(?:up|down|left|right|home|end|pageup|pagedown|escape)$/iu

/**
 * Whether an input may go with that menu open: a key that only moves the mark or closes the menu,
 * an item of the bar by the names on the way to it, and the marked item of another menu as it is
 * marked right now. A key that chooses never goes: what it chooses is pressed by its names.
 */
export function fitsMenu(input: WindowInput, menu: string): boolean {
  if (input.action === 'menu') return !isMarkedItem(input.menu) || input.menu === menu

  return 'keys' in input && MOVES.test(input.keys)
}

/**
 * The same key as the choice of the item marked in the open menu, by the names on the way to it:
 * one that deletes or sends when that item does. Null with no menu open, and when nothing tells
 * which item the key would choose: that key stays as it is, and does not leave with a menu open.
 */
export function keyInMenu(step: WorkStep, cursor: () => AxFacts | null): WorkStep | null {
  const { direct, said } = step

  if (direct?.action !== 'keys' || !choosesItem(direct.keys)) return null
  const menu = cursor()?.menu

  if (!menu) return null
  // What the item says it does comes before what the Bot says of the key.
  const ends =
    endingOfMenuPath(menu) ?? (said.ends === 'send' || said.ends === 'delete' ? said.ends : null)

  return {
    direct: { action: 'menu', menu },
    selector: null,
    step: null,
    said,
    ends,
    recipient: null,
    marked: false,
    mark: ends ? { ends, what: 'other', to: step.mark?.to ?? null } : null,
    keepsGoing: false,
  }
}
