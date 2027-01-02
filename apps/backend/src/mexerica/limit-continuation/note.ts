// A usage limit can cut a turn that already answered or ran a tool. Its message never runs again:
// once the limit renews, the agent is asked to go on from where it stopped, in the same session.
import { noticeChannelId } from '@/lib/agent/db/channel-notes'
import { systemSender } from '@/lib/agent/message-system-sender'
import { speaksInOf } from '@/lib/agent/pending-message-types'
import { memoryCutTurn } from '@/lib/claude-code-preview/runtime-refusal'
import { answersAgain } from '@/mexerica/answer-again/marks'
import { safeToolName } from '@/mexerica/turn-pause/observer'

import { LIMIT_NOTE_ID, LIMIT_SENDER } from './sender'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

export const isLimitNote = (messageId: string | undefined) => LIMIT_NOTE_ID.test(messageId ?? '')

/** How many times the message behind this one was cut already. */
export const timesCut = (messageId: string) => Number(LIMIT_NOTE_ID.exec(messageId)?.[2] ?? 0)

/** One per cut: a message cut again asks under its next number. */
function noteId(messageId: string) {
  const [, first = messageId] = LIMIT_NOTE_ID.exec(messageId) ?? []

  return `${first}-after-limit-${String(timesCut(messageId) + 1)}`
}

/**
 * The tools a turn ran, by name and count only: never what they were given or answered. A step
 * whose name is a sentence, which can quote a command, is only counted.
 */
export function stepsDone(steps: readonly { toolName: string }[]): string {
  const counts = new Map<string, number>()
  let unnamed = 0

  for (const { toolName } of steps) {
    const name = safeToolName(toolName)

    if (name) counts.set(name, (counts.get(name) ?? 0) + 1)
    else unnamed++
  }
  const named = [...counts].map(([name, count]) => `${name} x${String(count)}`)

  return [...named, ...(unnamed ? [`${named.length ? '+' : ''}${String(unnamed)}`] : [])].join(', ')
}

const STEPS = 'Steps already run: '
const CUT =
  'The usage limit of your AI stopped you in the middle of the last request. Go on from where you stopped.'
const MEMORY_CUT =
  'Your computer ran out of memory in the middle of the last request, so you were stopped. Go on from where you stopped, with fewer heavy programs at once.'

export const REQUEST = 'That request, in case you no longer have it:\n'
const MOVED =
  'The usage limit of the AI this conversation ran on stopped the last request in the middle, so it moved to you. Check what was already done, then go on from where it stopped.'

/** What the note says was run, to tell the person when the agent cannot go on. */
export const stepsOfNote = (text: string) =>
  text
    .split('\n')
    .find((line) => line.startsWith(STEPS))
    ?.slice(STEPS.length)

/** What the agent reads, after the line people see. */
const instruction = (cut: string, steps: string, say: string) =>
  [
    cut,
    'Nothing is run again for you. Do not repeat a step that already ran, above all one with an outside effect (a message sent, something published, paid, signed or deleted). If you cannot tell whether a step took effect, check first or ask the person.',
    ...(steps ? [`${STEPS}${steps}`] : []),
    ...(say ? [say] : []),
    'Anything that needs approval asks again.',
  ].join('\n')

/** Whether a note was handed to the AI the conversation moved to, which never held the turn. */
export const handedOver = (text: string) => text.includes(MOVED)

/** The note as the AI the conversation moved to reads it, under a new line for people. */
export function handOver(note: PendingUserMessage, seen: string): PendingUserMessage {
  const at = note.renderedText.indexOf(CUT)

  return at < 0
    ? note
    : { ...note, renderedText: `${seen}\n\n${note.renderedText.slice(at).replace(CUT, MOVED)}` }
}

/**
 * The message `id` that takes the place of `cut` in the queue. A chat's wake and a person's send become
 * a note of ours, as the chat's posts are read and the person's words must not show twice. Any
 * other keeps who sent it, so its answer goes where the first one would.
 */
export function noteFor(
  cut: PendingUserMessage,
  id: string,
  /** Its text, given where the answer is to be said, if in a chat. */
  textOf: (say: string) => string,
): PendingUserMessage {
  const channelId =
    (cut.source === 'agent.resource' ? noticeChannelId(cut.metadata?.sender.id) : undefined) ??
    speaksInOf(cut)
  const {
    answers: _answers,
    answerSessionId: _session,
    answerAttachments: _files,
    chat,
    contentHash: _hash,
    computerWait: _wait,
    awayTries: _away,
    offlineSince: _offline,
    queueSequence: _sequence,
    ...kept
  } = cut
  const ours = cut.source === 'app' || chat || channelId || cut.answers || cut.computerWait

  return {
    ...kept,
    ...(ours ? { source: 'agent.resource', metadata: systemSender(LIMIT_SENDER, 'Mexerica') } : {}),
    ...(channelId ? { speaksIn: channelId } : {}),
    id,
    renderedText: textOf(
      channelId
        ? `You were answering in the chat ${channelId}: say it there with channel_post, since your turn's own text is never shown in the chat.`
        : '',
    ),
    receivedAt: new Date().toISOString(),
    ownTurn: true,
    attempts: undefined,
  }
}

/** The note that goes on with a turn a usage limit or a full memory cut. */
export function continuationOf(
  cut: PendingUserMessage,
  seen: string,
  steps: string,
  /** The computer ran out of memory; `unseen`, before the agent made anything of the request. */
  { memory = false, unseen = false } = {},
): PendingUserMessage {
  const request = unseen ? `\n\n${REQUEST}${cut.renderedText.split(REQUEST).at(-1)!}` : ''

  return {
    ...noteFor(
      cut,
      noteId(cut.id),
      (say) => `${seen}\n\n${instruction(memory ? MEMORY_CUT : CUT, steps, say)}${request}`,
    ),
    // Past the quick tries: the limit it waits for was just reached.
    attempts: 3,
  }
}

/** The agent no longer holds the turn it should go on with, so only the person can say what to do. */
export class CannotContinueError extends Error {
  constructor(readonly steps = '') {
    super(
      [
        'The usage limit stopped the agent halfway, and it no longer has that turn, so it did not go on by itself.',
        ...(steps ? [`${STEPS}${steps}.`] : []),
        'Ask it to continue if you want it to.',
      ].join(' '),
    )
    this.name = 'CannotContinueError'
  }
}

/** What the conversation says of a cut turn: the limit and what comes next, or only what to do. */
export const sayingNext = <T extends { message: string }>(
  interruption: T,
  error: unknown,
  next?: string,
): T =>
  next
    ? {
        ...interruption,
        message:
          error instanceof CannotContinueError || memoryCutTurn(error) || answersAgain(error)
            ? next
            : [interruption.message, next].join(' '),
      }
    : interruption
