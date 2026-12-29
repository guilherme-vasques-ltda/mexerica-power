import { optional } from './env'

/**
 * Erasing the conversations of a deleted account. Off unless set, as it cannot be undone.
 */
export function mexericaAccountChatsConfig() {
  const mode = optional('MEXERICA_ACCOUNT_CHATS_ERASURE')

  return {
    /** `count` only logs what `erase` would take. Anything else is off. */
    mode: mode === 'erase' || mode === 'count' ? mode : ('off' as const),
    /** What the person wrote where others go on: its text goes, unless `keep`. */
    sharedText:
      optional('MEXERICA_ACCOUNT_SHARED_TEXT') === 'keep' ? ('keep' as const) : ('remove' as const),
  }
}
