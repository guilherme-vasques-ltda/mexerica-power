import { bool, boundedInt } from './env'

/**
 * Private rooms (MEP-396): one person plus one bot, text only, sealed on their
 * own devices. The server stores metadata, HPKE-wrapped room keys and opaque
 * sealed packets — never text, never the room key. Off unless the operator
 * sets it; a bad value elsewhere then never stops the server from starting.
 */
export type MexericaPrivateRoomsSettings = {
  enabled: boolean
  /** The largest sealed packet one request may carry, in KB (1024 bytes). */
  maxPacketKb: number
  /** The most packets one room may hold. */
  maxPackets: number
}

const OFF: MexericaPrivateRoomsSettings = {
  enabled: false,
  maxPacketKb: 256,
  maxPackets: 100000,
}

export function mexericaPrivateRoomsConfig(): MexericaPrivateRoomsSettings {
  if (!bool('MEXERICA_PRIVATE_ROOMS', false)) return OFF

  return {
    enabled: true,
    maxPacketKb: boundedInt('MEXERICA_PRIVATE_ROOMS_MAX_PACKET_KB', 256, { min: 16, max: 4096 }),
    maxPackets: boundedInt('MEXERICA_PRIVATE_ROOMS_MAX_PACKETS', 100000, {
      min: 100,
      max: 10_000_000,
    }),
  }
}
