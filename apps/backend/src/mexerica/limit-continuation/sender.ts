/** Signs the note that asks an agent to go on with the turn a usage limit cut. */
export const LIMIT_SENDER = 'mexerica:usage-limit'
/** The id of that note: the cut message's own, and how many times it was cut. */
export const LIMIT_NOTE_ID = /^(.+)-after-limit-(\d+)$/u
