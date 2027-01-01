// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A click that came alone, from Live or "click this": nobody asked about it yet, so what it presses
// says whether the person is asked first.
import { endingOfDrop, endingOfLabel, targetIn } from './label-ending.ts'
import { isBarDestination } from '../../../../../../packages/skyberga/src/bar.ts'

import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { HoldFor, SkybergaHold } from './hold.ts'
import type { Ending } from './label-ending.ts'

/** Null when it takes no question. */
export function clickQuestion(
  { action, args, target }: ActionIntent,
  ending?: Ending | null,
): HoldFor | null {
  if (action !== 'click' || args.button === 'right') return null
  const { role, redactedLabel } = target.semantic
  const ends = args.to
    ? endingOfDrop(args.to.redactedLabel)
    : (ending?.ends ?? endingOfLabel(redactedLabel, role))
  const to = args.to ? null : targetIn(ending?.name ?? redactedLabel)

  return ends && { kind: ends, what: 'other', to: isBarDestination(to) ? to : null }
}

/** For the session: the question of a click. None when the person already said yes to that. */
export const asksFirst =
  (hold: () => Pick<SkybergaHold, 'wait'>) =>
  (intent: ActionIntent, ending?: Ending | null, agreed?: HoldFor['kind']) => {
    const question = clickQuestion(intent, ending)

    if (!question || question.kind === agreed) return null

    return async (signal: AbortSignal) => {
      const held = await hold().wait(intent.grant, question, signal)

      return held !== null && typeof held === 'object'
    }
  }
