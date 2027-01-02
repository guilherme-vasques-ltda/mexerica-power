// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A click that came alone, from Live or "click this": nobody asked about it yet, so what it presses
// says whether the person is asked first.
import { forBar } from './amount.ts'
import { everyone } from './addressed.ts'
import { aimedAt, aimKey } from './aim.ts'
import { endingOfDrop, endingOfLabel } from './label-ending.ts'
import { messageShown } from './message-text.ts'

import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { HoldFor, SkybergaHold } from './hold.ts'
import type { createAddressed } from './addressed.ts'
import type { Agreed, Aim } from './aim.ts'

/**
 * The question before a button that goes on with a notice: what the notice says, and the name of the
 * button when that does not say that it deletes.
 */
export function noticeQuestion({ name, deletes, notice }: Aim): HoldFor | null {
  const says = deletes ?? notice
  const message = says && messageShown(says).message

  if (!deletes) return message ? { kind: 'delete', what: 'other', to: null, message } : null

  return { kind: 'approve', what: 'other', to: forBar(name), ...(message && { message }) }
}

/** Null when it takes no question. */
export function clickQuestion(
  { action, args, target }: ActionIntent,
  aim?: Aim | null,
  /** Who the message in that window was written to. */
  people: readonly string[] = [],
): HoldFor | null {
  if (action !== 'click' || args.button === 'right') return null
  const notice = !args.to && aim && noticeQuestion(aim)

  if (notice) return notice
  const { role, redactedLabel } = target.semantic
  const ends = args.to
    ? endingOfDrop(args.to.redactedLabel)
    : (aim?.ends ?? endingOfLabel(redactedLabel, role))

  if (!ends && aim?.unsaid) return { kind: 'approve', what: 'other', to: forBar(aim.name) }

  const to = forBar(args.to ? aim?.name : aimedAt(aim))

  return ends && { kind: ends, what: 'other', to: ends === 'send' ? everyone(to, people) : to }
}

/**
 * For the session: the question of a click. None when the person already said yes to this very
 * button, and `changed` when the yes was for another.
 */
export const asksFirst =
  (
    hold: () => Pick<SkybergaHold, 'wait'>,
    addressed?: Pick<ReturnType<typeof createAddressed>, 'at' | 'sent'>,
  ) =>
  (intent: ActionIntent, aim?: Aim | null, agreed?: Agreed) => {
    const same = !!agreed && agreed.aim === aimKey(aim)

    if (agreed && agreed.kind !== 'approve' && !same) return async () => 'changed' as const
    const question = clickQuestion(intent, aim, addressed?.at(intent.target))

    // In a notice, the yes is to what it said.
    if (!question || (aim?.deletes && same)) return null
    // Any yes to this button is enough for one that does not say what it does.
    if (!aim?.deletes && agreed && ['approve', agreed.kind].includes(question.kind)) return null

    return async (signal: AbortSignal) => {
      const held = await hold().wait(intent.grant, question, signal)
      const yes = held !== null && typeof held === 'object'

      if (yes && question.kind === 'send') addressed?.sent(intent.target, false)

      return yes
    }
  }
