// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A click that came alone, from Live or "click this": nobody asked about it yet, so what it presses
// says whether the person is asked first.
import { endingOfDrop, endingOfLabel } from './label-ending.ts'

import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { HoldFor, SkybergaHold } from './hold.ts'

/** Null when it takes no question. */
export function clickQuestion({ action, args, target }: ActionIntent): HoldFor | null {
  if (action !== 'click' || args.button === 'right') return null
  const { role, redactedLabel } = target.semantic
  const ends = args.to ? endingOfDrop(args.to.redactedLabel) : endingOfLabel(redactedLabel, role)

  return ends && { kind: ends, what: 'other', to: null }
}

/** For the session: the question of a click, ready to be asked. */
export const asksFirst = (hold: () => Pick<SkybergaHold, 'wait'>) => (intent: ActionIntent) => {
  const question = clickQuestion(intent)

  return (
    question &&
    (async (signal: AbortSignal) => {
      const held = await hold().wait(intent.grant, question, signal)

      return held !== null && typeof held === 'object'
    })
  )
}
