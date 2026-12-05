import { bool } from './env'

/** Emoji reactions on messages (MEP reactions). Off unless set, and announced to the apps. */
export function mexericaReactionsConfig() {
  return {
    /** People and bots react to messages, and each person can turn the bot's emoji off. */
    enabled: bool('MEXERICA_REACTIONS', false),
  }
}
