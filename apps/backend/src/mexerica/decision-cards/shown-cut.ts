// What the apps are told of an approval cut by a crash: it waits as any other, with what it asked read
// from the server's own record, as the computer no longer has it.
import type { AskedAction } from './asked'
import type { ApprovalCard } from './store'

type Shown = Pick<ApprovalCard, 'status' | 'cut' | 'delivery'>

/** An answer that could not be sent stays in sight; any other ends the card. */
export function shownStatus({ status, cut, delivery }: Shown): ApprovalCard['status'] {
  if (!cut) return status
  if (status === 'timed_out') return 'waiting'

  return status === 'answered' && delivery !== 'failed' ? 'finished' : status
}

const cutShort = (text?: string) => text?.endsWith('…')

/** The call as an open request shows it. None when the record holds only a part: nobody may allow what they cannot read. */
export function keptCall({ title = '', description, command, input, payment, risk }: AskedAction) {
  if ([command, description].some(cutShort)) return undefined
  try {
    const rest: unknown = input === undefined ? {} : JSON.parse(input)

    if (!rest || typeof rest !== 'object') return undefined

    return {
      title,
      input: {
        ...rest,
        ...(command !== undefined && { command }),
        ...(description !== undefined && { description }),
      },
      ...(payment && { payment }),
      ...(risk && { risk }),
    }
  } catch {
    // Cut to fit the record.
    return undefined
  }
}

/**
 * What a card left without its computer asked, for the person who answers it. `away`: the computer
 * did not say, so one that still waits is told from the record too. An app asks for it only once.
 */
export function cutCall(
  cards: ApprovalCard[] | undefined,
  userId: string,
  waitId: string,
  away?: boolean,
) {
  const card = cards?.find((one) => one.waitId === waitId && one.actorUserId === userId)
  const left =
    (card?.cut && card.status === 'timed_out') || (away && card?.call && card.status === 'waiting')

  return left && card?.action ? keptCall(card.action) : undefined
}
