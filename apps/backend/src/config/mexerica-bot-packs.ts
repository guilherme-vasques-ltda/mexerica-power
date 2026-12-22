import { optional } from './env'

/**
 * Packs per Bot (MEP-1574): on unless `MEXERICA_BOT_PACKS` is 0, false, no or off. A Bot whose owner chose
 * nothing keeps what it has today. Off, no state is read or written and nothing is announced. Read
 * each time.
 */
export function mexericaBotPacksConfig() {
  return {
    get enabled() {
      return !/^(?:0|false|no|off)$/iu.test(optional('MEXERICA_BOT_PACKS') ?? '')
    },
  }
}
