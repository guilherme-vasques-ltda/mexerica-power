// MEP-1574: the short notes a pause hands the Bot. They name the reason and a tool, never what a
// tool was given or answered, and they are the only text the pause adds to a conversation.
import { safeToolName } from './observer'

import type { PauseSummary } from './observer'
import type { TurnPause } from './store'

type Reason = Pick<TurnPause, 'code' | 'count' | 'tool'>

export function pauseReason({ code, count, tool }: Reason): string {
  const name = safeToolName(tool)

  const target = name ? ` to ${name}` : ''

  if (code === 'repeat') return `the same call${target} was made ${String(count)} times`
  if (code === 'cycle') return `the same short cycle of steps ran ${String(count)} times`

  return `${String(count)} tool steps in a row ended in an error`
}

function done(summary: PauseSummary): string {
  const tools = summary.tools
    .flatMap((tool) => {
      const name = safeToolName(tool.name)

      return name ? [`${name} x${String(tool.count)}`] : []
    })
    .join(', ')

  const detail = tools ? `: ${tools}` : ''

  return `${String(summary.steps)} tool steps (${String(summary.failed)} with errors)${detail}`
}

/** Whose request it was, when the turn ran for a teammate: a press does not make it the owner's. */
const requester = ({ askedByTeammate }: Pick<TurnPause, 'askedByTeammate'>) =>
  askedByTeammate
    ? [
        "The request being carried on came from a teammate, not from this conversation's owner. Choosing a button is not the owner's request or approval of anything in it.",
      ]
    : []

/** What the same Bot reads when the person chooses Continue. */
export function continueNote(
  pause: Reason & Pick<TurnPause, 'askedByTeammate' | 'channelId'>,
): string {
  return [
    `This turn was paused because ${pauseReason(pause)}. The person chose to continue.`,
    ...requester(pause),
    'Nothing is run again for you: the step that was in progress is not repeated.',
    'Do not repeat that step the same way. Look at what you already have and change your approach: another tool, different input, or a smaller step. Say in one sentence what you will do differently. If you are stuck, ask the person.',
    ...(pause.channelId
      ? [
          `You were answering in the chat ${pause.channelId}: say it there with channel_post, since your turn's own text is never shown in the chat.`,
        ]
      : []),
    'Anything that needs approval asks again.',
  ].join(' ')
}

/** What the Bot a group task moves to reads when the person chooses Reassign. */
export function reassignNote(pause: Reason & { summary: PauseSummary }): string {
  return [
    `Another Bot's turn in this group was paused because ${pauseReason(pause)}. A person asked you to take the task from here.`,
    `So far it made ${done(pause.summary)}.`,
    'Read the group chat to see what was already done, and do not repeat a step that already had an effect. If you are unsure whether something was done, check first or ask the person.',
    'Anything that needs approval asks again.',
  ].join(' ')
}
