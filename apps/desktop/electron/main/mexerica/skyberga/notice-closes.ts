// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A button that put its own notice away did its job, and nothing else is left to see of it. That is
// enough only for one that does nothing else: not one that may send, pay, delete or agree.
import { approves } from '../../../../shared/mexerica/skyberga-saved/approves.ts'
import { books } from './booking-labels.ts'
import { careOf } from './careful-labels.ts'
import { leaves } from './form-buttons.ts'
import { noticeIn } from './notice-deletes.ts'
import { paysNow } from './pay-labels.ts'
import { nameOf } from './beside.ts'

import type { Aim } from './aim.ts'
import type { AxSnapshot } from './ax-resolver.ts'

/** Whether a text speaks of something the person answers for. */
function matters(text: string) {
  const { sends, signs, pays, deletes, trashes } = careOf(text.normalize('NFKC').toLowerCase())

  return (
    sends ||
    signs ||
    pays ||
    deletes ||
    trashes ||
    paysNow(text, false) ||
    books(text) ||
    approves(text)
  )
}

/** By the name of the button and by what its notice says, never by what the Bot says it does. */
export function onlyCloses(window: Pick<AxSnapshot, 'nodes' | 'cut'>, aim: Aim | null | undefined) {
  if (!aim || aim.ends || aim.charges || aim.unsaid || approves(aim.name)) return false
  const notice = window.cut ? null : noticeIn(window)

  return (
    !!notice &&
    (leaves(aim.name) ||
      !notice.some((one) => one.role !== 'AXButton' && matters(nameOf(one) ?? '')))
  )
}
