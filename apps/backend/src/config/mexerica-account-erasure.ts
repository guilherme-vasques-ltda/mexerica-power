import { optional } from './env'

/**
 * Erasing all a deleted account keeps in the inherited collections: its conversations, computers,
 * credentials and personal rows. Off unless set, as it cannot be undone.
 */
export function mexericaAccountErasureConfig() {
  const mode = optional('MEXERICA_ACCOUNT_FULL_ERASURE')

  return {
    /** `count` only logs what `erase` would take. Anything else is off. */
    mode: mode === 'erase' || mode === 'count' ? mode : ('off' as const),
  }
}
