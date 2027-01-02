import { isRoutineActivity } from '../../../components/agent/panel/activity.ts'
import { withoutNoResponsePlaceholder } from '../../../components/agent/panel/stoppedTurn.ts'
import { isInvisiblePart } from '../../../components/agent/panel/toolRuns.ts'
import { isAlwaysVisiblePart } from '../../activity-detail/filter.ts'
import { TURN_PART } from '../../chat/checkpoints/turnPart.ts'

import type { Message } from '../../../components/agent/panel/model'
import type { Part } from '../../../components/agent/panel/parts'

export type QuietGroup = { messages: Message[]; count: number }
export type QuietWakes = { hidden: Set<string>; groups: Map<string, QuietGroup> }

/** The runtime's "(no response)": how a turn says it has nothing to tell. */
const isSilence = (part: Part) => withoutNoResponsePlaceholder([part]).length === 0

const FILE_OR_FAILURE = new Set(['local-file', 'image', 'transfer-upload', 'turn-interrupted'])

/** Nothing in it is for the person. Whatever is not known to be routine counts as for them. */
function isCalm(part: Part): boolean {
  if (isInvisiblePart(part) || part.type === 'memory-provenance' || part.type === TURN_PART)
    return true
  if (isSilence(part)) return true
  if (part.type === 'tool') {
    // An approval stays in sight after its answer, and so does what was posted in a group chat.
    if (part.approval || part.authorization?.decision === 'require_auth') return false
    if (/(?:^|__|: )channel_post$/u.test(part.toolName)) return false
  }

  return isRoutineActivity(part) && !isAlwaysVisiblePart(part)
}

const isAnswer = (part: Part) =>
  part.type === 'text' &&
  part.phase !== 'commentary' &&
  Boolean(part.text.trim()) &&
  !isSilence(part)

/** A turn: the messages that open it, then the replies until the next one of those. */
function turnsOf(messages: Message[]) {
  const turns: { opens: Message[]; replies: Message[] }[] = []

  for (const message of messages) {
    const turn = turns.at(-1)

    if (message.role !== 'user') turn?.replies.push(message)
    else if (turn && !turn.replies.length) turn.opens.push(message)
    else turns.push({ opens: [message], replies: [] })
  }

  return turns
}

/**
 * Which of Berga's background wakes fold into one line (MEP-2768). A turn with nothing for the
 * person folds whole; one with an answer folds only its wakes; anything in doubt stays.
 * A group is keyed by its first message, where its line is drawn.
 */
export function quietWakes(
  messages: Message[],
  {
    running,
    protectedIds,
    boundaryIds,
  }: { running: boolean; protectedIds: ReadonlySet<string>; boundaryIds: ReadonlySet<string> },
): QuietWakes {
  const hidden = new Set<string>()
  const groups = new Map<string, QuietGroup>()
  let group: QuietGroup | undefined
  const turns = turnsOf(messages)

  turns.forEach(({ opens, replies }, index) => {
    const all = [...opens, ...replies]
    const candidate =
      opens.every((message) => message.metadata?.bergaWake) &&
      replies.length > 0 &&
      !(running && index === turns.length - 1) &&
      !all.some((message, at) => at > 0 && boundaryIds.has(message.id)) &&
      !all.some((message) => protectedIds.has(message.id) || message.stoppedByUser) &&
      !replies.some((reply) => reply.parts.some((part) => FILE_OR_FAILURE.has(part.type)))
    const silent =
      candidate &&
      opens.every((message) => message.metadata?.bergaWake === 'quiet') &&
      replies.every((reply) => reply.parts.every(isCalm))
    const answered = candidate && !silent && replies.some((reply) => reply.parts.some(isAnswer))

    if (!silent && !answered) {
      group = undefined

      return
    }
    if (!group || boundaryIds.has(opens[0].id)) {
      group = { messages: [], count: 0 }
      groups.set(opens[0].id, group)
    }
    for (const message of silent ? all : opens) {
      group.messages.push(message)
      hidden.add(message.id)
    }
    group.count += opens.length
    // A visible answer closes the line.
    if (answered) group = undefined
  })

  return { hidden, groups }
}
