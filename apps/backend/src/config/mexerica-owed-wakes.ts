import { bool } from './env'

export function mexericaOwedWakesConfig() {
  return {
    // Wakes an Agent again for a post its server died before delivering. False turns it off.
    enabled: bool('MEXERICA_OWED_WAKES_ENABLED', true),
  }
}
