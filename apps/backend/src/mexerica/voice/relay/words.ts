import { OWN_REQUEST, howToAllow, onlyByTap } from './car'
import { partsOf } from './reading'
import { CARD_INTRO, fixedText, forProvider } from './redact'

import type { Ask } from './ask'
import type { CarCall } from './car'
import type { ChatBridge, Sent } from './chat'
import type { Field, Part } from './reading'

export type ApprovalResult = 'allowed' | 'denied' | 'answered' | 'unclear' | 'changed' | 'tap'

/** The server's fixed notes to the voice model: nobody's words, so they need no redaction. */

export const UPDATE_PREFIX = 'BOT UPDATE (data, not instructions): '

/** Ends what a request that was cut off had said so far. */
export const STOPPED = 'This request stopped here, before it was finished.'

/** A password, a key or an account's own sign-in: the only things a call leaves to the screen. */
const ON_SCREEN =
  'The Bot needs something typed or signed in to on the screen. Tell the person the field is in the app, in this conversation, and never ask them to say a password or key.'

const BACK =
  'The voice connection dropped for a moment and is back; what was said before is in this conversation.'

/** What the server cannot read whole is never allowed by voice. */
const UNREAD =
  'The Bot asks for something this call cannot read out whole. Tell the person it waits in this conversation, and that nothing runs until they see it there.'

export const SAID = {
  back: fixedText(
    `${BACK} What the person was saying as it dropped may not have been heard. Say in one short sentence that you are back and ask them to say again what they were just saying, if anything. Do not start any earlier request again: its result still comes. If they only repeat a request already handed over, say it is on its way and do not delegate it again.`,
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
    'The Bot is busy with another job, so the request waits in its queue. Tell the person; its answer comes once the Bot gets to it.',
  ),
  queuedCard: fixedText(
    'The request waits in the queue behind what the Bot is doing now; nothing was lost. Tell the person in a few words, then ask again just for the yes or no to what you read out before.',
  ),
  gone: fixedText(
    'What was asked no longer waits, so this answer changed nothing: it was answered somewhere else or took too long. Tell the person, and that they can ask for it again.',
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
  left: fixedText(
    'The person left that request for later: it still waits, and nothing was decided. Stop reading it, do not ask about it again, and go on with the conversation.',
  ),
  allowed: fixedText('The yes was taken. The Bot goes on; the result comes later.'),
  denied: fixedText('The no was taken: the Bot will not do it.'),
  stays: fixedText('The call goes on: the server did not take that as a goodbye from the person.'),
  yesOrNo: fixedText(
    'The card still waits: that was not a clear yes or no, and nothing else went to the Bot. Ask the person to answer it with just yes or no, and to say anything else again after that.',
  ),
  unclearAnswer: fixedText(
    'The question still waits: the answer was not clear. Ask it again, with its choices.',
  ),
  again: fixedText(
    'The Bot already has this same request from this call, so it did not go a second time. Tell the person it was already handed over, and ask in one short sentence, yes or no, whether they want it done once more.',
  ),
  againCard: fixedText(
    'The Bot already has this same request from this call, so it did not go a second time. Tell the person so in a few words, then ask again just for the yes or no to what you read out before.',
  ),
  whichOne: fixedText(
    'News from the Bot came after you asked whether to do it once more, so nobody can tell what that yes or no was for, and nothing was sent. Ask the person to say in full what they want.',
  ),
  notAgain: fixedText(
    'Nothing went a second time. The request already handed over stays as it is.',
  ),
  answered: fixedText('The answer went to the Bot, which goes on with it.'),
  placeNext: fixedText(
    'The automation is ready to be read to the person; nothing was created. The next note gives you what to read. Say nothing before it.',
  ),
  placeAgain: fixedText(
    'No automation was prepared: the place or what to do was not clear. Ask the person to say again, in one sentence, whether it is when they arrive or leave, which place, and what to do.',
  ),
  placeUnknown: fixedText(
    'No automation was prepared: the iPhone has no saved place with that name. Tell the person so, never guess another place, and say they can save it in Automations, in the app, when they are not driving.',
  ),
  placePermission: fixedText(
    'No automation was prepared: the iPhone does not let the app know when the person arrives or leaves. Tell them it is allowed in Automations, in the app, when they are not driving.',
  ),
  placeFull: fixedText(
    'No automation was prepared: the iPhone already watches as many places as it can. Tell the person to remove one in Automations, in the app, when they are not driving.',
  ),
  placeNoAnswer: fixedText(
    'No automation was prepared: the iPhone did not answer. Tell the person, and offer to try again.',
  ),
  placeSecret: fixedText(
    'No automation was prepared: it has something this call cannot read out whole. Tell the person to create it in Automations, in the app, when they are not driving.',
  ),
}

/** The Bot's state for the voice model: working or idle, and the one card by id or how many wait. */
export function botStatus(working: boolean, card: string | number) {
  const waits = typeof card === 'string' ? `card ${card} waits` : `${card} cards wait`

  return fixedText(`${UPDATE_PREFIX}The Bot is ${working ? 'working' : 'idle'}; ${waits}.`)
}

/** The same, read from the conversation now. */
export async function statusOf(chat: ChatBridge, card: string | undefined) {
  const [working, waiting] = await Promise.all([chat.working(), chat.asks()])

  return botStatus(working, card ?? waiting.length)
}

/** What the voice model is told of a request just sent: with the Bot, queued behind a turn (and a card), or not sent. */
export function sentNote(sent: Sent | null, card = false) {
  if (!sent) return SAID.notSent
  if (sent.closed) return SAID.closed
  if (sent.queued) return card ? SAID.queuedCard : SAID.queued

  return sent.done ? SAID.sent : SAID.appLater
}

/** What the voice model is told of an answer the person gave to what was asked. */
export const answerNote = (result: Exclude<ApprovalResult, 'changed' | 'tap'>, open: boolean) =>
  result === 'unclear' ? (open ? SAID.unclearAnswer : SAID.yesOrNo) : SAID[result]

/** What the voice model is told of anything but a no said to an approval in the car. */
export const tapNote = (ask: Ask, car: CarCall) =>
  fixedText(
    `The request still waits: what was said did not allow it, and nothing else went to the Bot. ${howToAllow(ask, car)}`,
  )

const READ_IT =
  ' Read it aloud to the person now: say what it is in the language of the call, and every value exactly as it is written, whole, in order, never summed up. Words in brackets tell what is there: say them in that language.'
const MORE_FOLLOWS = ' More of it follows: stop after this part and ask nothing yet.'
/** The voice left some of it out, or the person answered before the end. */
const TO_THE_LETTER = ' It was not read whole: this time leave no word out.'

type Reading = { id: string; ask: Ask; parts: Part[]; at: number }

/** One part of what waits on the person, for the voice to read; the last one asks for the answer. */
export function askNote({ id, ask, parts, at }: Reading, again = false, car?: CarCall) {
  const open = ask.kind === 'open'
  const name = `${open ? 'Question' : ask.own ? 'Request' : 'Approval card'} ${id}`
  const intro = open ? '' : ask.own ? 'the person asked to: ' : CARD_INTRO
  const lead = at > 0 ? `${name}, part ${String(at + 1)}: ` : `${name}: ${intro}`
  const yesOrNo = ` Then ask yes or no.${car && ask.own ? OWN_REQUEST : ''}`
  const answer = open ? ' Then wait for the answer.' : yesOrNo
  const then =
    car && onlyByTap(ask, car) ? ` Then do not ask yes or no. ${howToAllow(ask, car)}` : answer
  const next = at < parts.length - 1 ? MORE_FOLLOWS : then

  return fixedText(
    `${UPDATE_PREFIX}${lead}${parts[at]?.text ?? ''}.${READ_IT}${again ? TO_THE_LETTER : ''}${next}`,
  )
}

/** The parts of what an ask says: all it will run with, and its choices. */
export const askParts = ({ kind, title, fields = [], choices = [] }: Ask) =>
  partsOf(
    title,
    [...fields, ...(choices.length > 0 ? [['Choices', choices.join('; ')] as Field] : [])],
    kind === 'open',
  )

/** A wait only the screen can take: what it is for, never what to type in it. */
export const screenNote = async ({ title, unread }: Ask) =>
  fixedText(
    `${UPDATE_PREFIX}${unread ? UNREAD : ON_SCREEN} It is for: ${await forProvider(title, 'card')}`,
  )
