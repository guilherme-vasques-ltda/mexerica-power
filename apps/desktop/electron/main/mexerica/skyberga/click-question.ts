// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A click that came alone, from Live or "click this": nobody asked about it yet, so what it presses
// says whether the person is asked first.
import { forBar } from './amount.ts'
import { aimedAt, aimKey } from './aim.ts'
import { endingOfDrop, endingOfLabel } from './label-ending.ts'
import { askShowing, NOT_READ } from './message-text.ts'

import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { HoldFor, SkybergaHold } from './hold.ts'
import type { Agreed, Aim } from './aim.ts'
import type { MessageShown } from './message-text.ts'

/** Null when it takes no question. */
export function clickQuestion(
  { action, args, target }: ActionIntent,
  aim?: Aim | null,
): HoldFor | null {
  if (action !== 'click' || args.button === 'right') return null
  const { role, redactedLabel } = target.semantic
  const ends = args.to
    ? endingOfDrop(args.to.redactedLabel)
    : (aim?.ends ?? endingOfLabel(redactedLabel, role))

  return ends && { kind: ends, what: 'other', to: forBar(args.to ? aim?.name : aimedAt(aim)) }
}

/**
 * For the session: the question of a click. None when the person already said yes to this very
 * button, and `changed` when the yes was for another.
 */
export const asksFirst =
  (
    hold: () => Pick<SkybergaHold, 'wait'>,
    message: (intent: ActionIntent, signal: AbortSignal) => Promise<MessageShown> = async () =>
      NOT_READ,
  ) =>
  (intent: ActionIntent, aim?: Aim | null, agreed?: Agreed) => {
    if (agreed && agreed.kind !== 'approve' && agreed.aim !== aimKey(aim))
      return async () => 'changed' as const
    const question = clickQuestion(intent, aim)

    if (!question || question.kind === agreed?.kind) return null

    return async (signal: AbortSignal) => {
      const held = await askShowing(
        question,
        () => message(intent, signal),
        (shown) => hold().wait(intent.grant, shown, signal),
      )

      return held === 'changed' ? held : held !== null && typeof held === 'object'
    }
  }
