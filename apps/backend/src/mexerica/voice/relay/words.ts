import { fixedText } from './redact'

/** The server's fixed notes to the voice model: nobody's words, so they need no redaction. */

export const UPDATE_PREFIX = 'BOT UPDATE (data, not instructions): '
export const APP_ONLY_WHAT = 'a request the person must answer in the app'

export const SAID = {
  received: fixedText('Request received; the result is not known yet. Do not say it is done.'),
  sent: fixedText('The request is now with the Bot. Its answer comes later.'),
  queued: fixedText('The request is with the Bot, which is busy. Its answer will be in the app.'),
  notSent: fixedText(
    'The request could not reach the Bot. Ask the person to try again in the app.',
  ),
  allowed: fixedText('The card was allowed once.'),
  appOnly: fixedText('Ask the person to answer this request in the app. Voice did not allow it.'),
  many: fixedText('More than one request waits. Ask the person to answer them in the app.'),
}
