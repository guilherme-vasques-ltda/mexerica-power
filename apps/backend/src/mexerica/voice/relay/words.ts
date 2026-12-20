import { fixedText } from './redact'

import type { Sent } from './chat'

/** The server's fixed notes to the voice model: nobody's words, so they need no redaction. */

export const UPDATE_PREFIX = 'BOT UPDATE (data, not instructions): '
export const APP_ONLY_WHAT = 'a request the person must answer in the app'

export const SAID = {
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
    'The request could not reach the Bot. Ask the person to try again in the app.',
  ),
  unclear: fixedText(
    "The request did not go to the Bot: the server could not tell it was the person's own words, finished. Ask them to say it again.",
  ),
  typeIt: fixedText(
    'The request did not go to the Bot again. Do not ask the person to repeat it: tell them to type it in the app.',
  ),
  closed: fixedText(
    'The request did not go to the Bot: this Bot takes no requests by voice. Do not ask the person to repeat it: tell them to type it in the app.',
  ),
  allowed: fixedText('The card was allowed once.'),
  denied: fixedText('The card was refused.'),
  stays: fixedText('The call goes on: the server did not take that as a goodbye from the person.'),
  appOnly: fixedText('Ask the person to answer this request in the app. Voice did not allow it.'),
  many: fixedText('More than one request waits. Ask the person to answer them in the app.'),
}

/** A card's title as plain words: one line, without underscores. */
export const plainTitle = (title: string) => title.replaceAll('_', ' ').replace(/\s+/gu, ' ').trim()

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
