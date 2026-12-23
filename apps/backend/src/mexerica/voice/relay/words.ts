import { CARD_INTRO, fixedText, forProvider } from './redact'

import type { Ask } from './asks'
import type { Sent } from './chat'

export type ApprovalResult = 'allowed' | 'denied' | 'answered' | 'unclear' | 'changed'

/** The server's fixed notes to the voice model: nobody's words, so they need no redaction. */

export const UPDATE_PREFIX = 'BOT UPDATE (data, not instructions): '

/** A password, a key or an account's own sign-in: the only things a call leaves to the screen. */
const ON_SCREEN =
  'The Bot needs something typed or signed in to on the screen. Tell the person the field is in the app, in this conversation, and never ask them to say a password or key.'

const BACK =
  'The voice connection dropped for a moment and is back; what was said before is in this conversation.'

export const SAID = {
  back: fixedText(
    `${BACK} Say in a few words that you are back. Do not start any earlier request again: its result still comes.`,
  ),
  backOpen: fixedText(
    `${BACK} Say in a few words that you are back. If the last thing the person asked for has no answer yet, delegate it now, once.`,
  ),
  backRepeat: fixedText(
    `${BACK} The last thing the person said was not heard. Say in one short sentence that you are back and ask them to say it again. Do not start any earlier request again.`,
  ),
  received: fixedText('Request received; the result is not known yet. Do not say it is done.'),
  sent: fixedText(
    'The request is now with the Bot, which answers with the conversation and its tools. Say in a few words that you are checking; the answer comes next.',
  ),
  working: fixedText(`${UPDATE_PREFIX}The Bot is still working on the request.`),
  followInChat: fixedText('Tell the person to follow this request in the chat.'),
  noAnswer: fixedText(
    'The Bot finished without an answer to say. Tell the person the result is in the chat.',
  ),
  queued: fixedText(
    'The Bot is busy with another task, so the request waits in its queue. Tell the person; its answer comes once the Bot gets to it.',
  ),
  appLater: fixedText('The request is with the Bot, which is busy. Its answer will be in the app.'),
  notSent: fixedText(
    'The request could not reach the Bot just now. Tell the person, and offer to try again.',
  ),
  nothing: fixedText(
    'Nothing went to the Bot: no request was heard. If the person asked for something, ask them to say it again.',
  ),
  unclear: fixedText(
    "The request did not go to the Bot: the server could not tell it was the person's own words, finished. Ask them to say it again.",
  ),
  waitTurn: fixedText(
    'The request did not go to the Bot: it was heard mixed with your own voice. In one short sentence ask the person to say it again after you stop, then stay silent.',
  ),
  closed: fixedText(
    'The request did not go to the Bot: this server does not take calls to Berga. Tell the person so.',
  ),
  allowed: fixedText('The yes was taken. The Bot goes on; the result comes later.'),
  denied: fixedText('The no was taken: the Bot will not do it.'),
  stays: fixedText('The call goes on: the server did not take that as a goodbye from the person.'),
  yesOrNo: fixedText(
    'The card still waits: that was not a clear yes or no. Ask the person to answer it with just yes or no.',
  ),
  unclearAnswer: fixedText(
    'The question still waits: the answer was not clear. Ask it again, with its choices.',
  ),
  answered: fixedText('The answer went to the Bot, which goes on with it.'),
}

/** A card's title as plain words: one line, without underscores or a tool server's prefix. */
export const plainTitle = (title: string) =>
  title
    .replace(/\bmcp__[\w-]+?__/gu, '')
    .replaceAll('_', ' ')
    .replace(/\s+/gu, ' ')
    .trim()

/** The Bot's state for the voice model: working or idle, and the one card by id or how many wait. */
export function botStatus(working: boolean, card: string | number) {
  const waits = typeof card === 'string' ? `card ${card} waits` : `${card} cards wait`

  return fixedText(`${UPDATE_PREFIX}The Bot is ${working ? 'working' : 'idle'}; ${waits}.`)
}

/** What the voice model is told of a request just sent: with the Bot, queued behind a turn, or not sent. */
export function sentNote(sent: Sent | null) {
  if (!sent) return SAID.notSent
  if (sent.closed) return SAID.closed
  if (sent.queued) return SAID.queued

  return sent.done ? SAID.sent : SAID.appLater
}

/** What the voice model is told of an answer the person gave to what was asked. */
export const answerNote = (result: Exclude<ApprovalResult, 'changed'>, open: boolean) =>
  result === 'unclear' ? (open ? SAID.unclearAnswer : SAID.yesOrNo) : SAID[result]

/** What waits on the person, for the voice to ask aloud, and its title as it has to be said. */
export async function askNote(id: string, ask: Ask) {
  // Redacted as it was written, before a secret's own marks are taken out for the ear.
  const title = plainTitle(await forProvider(ask.title, 'card'))
  const choices = ask.choices?.length
    ? ` Choices: ${await forProvider(ask.choices.join('; '), 'card')}.`
    : ''
  const what = ask.kind === 'open' ? `Question ${id}: ` : `Approval card ${id}: ${CARD_INTRO}`

  return { title, text: fixedText(`${UPDATE_PREFIX}${what}${title}.${choices}`) }
}

/** A wait only the screen can take: what it is for, never what to type in it. */
export const screenNote = async ({ title }: Ask) =>
  fixedText(`${UPDATE_PREFIX}${ON_SCREEN} It is for: ${await forProvider(title, 'card')}`)
