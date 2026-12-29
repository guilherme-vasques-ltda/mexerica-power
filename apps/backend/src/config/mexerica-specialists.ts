import { bool } from './env'

/**
 * Specialists: Bots that stay out of every list and work only when the person or their Berga calls
 * them. The Maintenance Bot is the first. On unless MEXERICA_MAINTENANCE_BOT=false.
 */
export type MexericaSpecialistsSettings = { maintenance: boolean }

export function mexericaSpecialistsConfig(): MexericaSpecialistsSettings {
  return { maintenance: bool('MEXERICA_MAINTENANCE_BOT', true) }
}
