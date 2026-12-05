import { config } from '@/config'
import { getConversation } from '@/lib/agent/db'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { getTeamMembership } from '@/lib/identity'

import { dialBridge } from './bridge-client'
import { whatsappReady } from './capabilities'
import { mongoNumberStore } from './numbers'
import { createMexericaWhatsappRoutes, ownBotOf } from './routes'
import { WhatsappService } from './service'
import { sessionSealKeys } from './session-crypto'
import { mongoSealedRows } from './session-rows'
import { sealedSessionVault } from './session-vault'

import type { WhatsappLink } from './routes'
import type { MexericaWhatsappSettings } from '@/config/mexerica-whatsapp'

let service: WhatsappService | undefined

const offline: WhatsappLink = {
  connected: () => false,
  startPairing: () => Promise.reject(new Error('WhatsApp is off')),
  pairingCode: () => Promise.reject(new Error('WhatsApp is off')),
  disconnect: () => Promise.reject(new Error('WhatsApp is off')),
  forget: () => Promise.reject(new Error('WhatsApp is off')),
  subscribe: () => () => {},
}

/** The one service of this server copy, created when the area is ready. */
function whatsappService(settings: MexericaWhatsappSettings): WhatsappService | undefined {
  if (!whatsappReady(settings)) return undefined
  if (service) return service
  const keys = sessionSealKeys(settings.sessionKey, settings.sessionKeyPrevious)
  const numbers = mongoNumberStore()

  service = new WhatsappService({
    dial: dialBridge(settings.bridgeUrl),
    token: settings.bridgeToken ?? '',
    vault: sealedSessionVault(mongoSealedRows(), () => keys),
    numbers,
    botAlive: async (number) =>
      isLiveBotOf(
        await getConversation(number.botId, number.ownerId, number.teamId),
        number.ownerId,
        number.teamId,
      ) && Boolean(await getTeamMembership(number.ownerId, number.teamId)),
    log: (event) => {
      console.info(`[mexerica-whatsapp] ${event}`)
    },
  })

  return service
}

/**
 * The routes, mounted once at boot. When the area is ready this also links to the bridge and
 * brings back every linked number; when it is off nothing starts.
 */
export function createWhatsappRoutes(settings = config.mexericaWhatsapp) {
  whatsappService(settings)?.start()

  return createMexericaWhatsappRoutes(settings, {
    numbers: mongoNumberStore(),
    link: () => whatsappService(settings) ?? offline,
    ownBot: ownBotOf,
  })
}
