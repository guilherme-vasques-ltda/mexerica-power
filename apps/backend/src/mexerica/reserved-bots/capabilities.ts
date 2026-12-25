import { config } from '@/config'

/** Announced on the Bots capabilities and /mexerica-reserved/capabilities, so an app asks before it shows anything. */
export function reservedBotCapabilities(enabled = config.mexericaReservedBots.enabled) {
  return enabled ? { reservedBots: 1 } : {}
}
