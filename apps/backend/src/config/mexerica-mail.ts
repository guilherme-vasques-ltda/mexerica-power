import { bool } from './env'

/** The E-mail plugin (MEP-1587), off by default. Read each time. */
export function mexericaMailConfig() {
  return {
    get enabled() {
      return bool('MEXERICA_MAIL', false)
    },
  }
}
