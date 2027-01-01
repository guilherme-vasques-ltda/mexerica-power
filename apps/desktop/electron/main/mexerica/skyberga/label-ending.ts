// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What pressing a control does, told by its name: whether it sends, pays or deletes.
import { careOf } from './careful-labels.ts'
import { paysNow } from './pay-labels.ts'

import type { EndingKind } from './hold.ts'

const spoken = (label: string) => label.normalize('NFKC').toLowerCase()
/** "Move to Trash", and not the Trash itself, which only opens. */
const trashes = (label: string) =>
  careOf(spoken(label)).trashes && (/\s/u.test(label.trim()) || !/\p{Script=Latin}/u.test(label))

export const endingOfDrop = (on: string): EndingKind | null =>
  careOf(spoken(on)).trashes ? 'delete' : null

/** What pressing a control with this name does, by its name alone. */
export function endingOfLabel(label: string, role = ''): EndingKind | null {
  if (paysNow(label, false)) return 'send'
  const care = careOf(spoken(label))

  if (care.denies || care.undoes) return null
  if (care.deletes || (/^AX(?:Button|MenuItem)$/u.test(role) && trashes(label))) return 'delete'

  return care.sends ? 'send' : null
}
