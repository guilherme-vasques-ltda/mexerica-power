import { optional } from './env'

/**
 * Packs per Bot (MEP-1574): off unless `MEXERICA_BOT_PACKS` is 1, true, yes or on. Off, no state is
 * read or written, nothing is announced and every Bot keeps what it has today. Read each time.
 */
export function mexericaBotPacksConfig() {
  return {
    get enabled() {
      return /^(?:1|true|yes|on)$/iu.test(optional('MEXERICA_BOT_PACKS') ?? '')
    },
  }
}
