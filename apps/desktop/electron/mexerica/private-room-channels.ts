// Private conversations (MEP-396 pilot) IPC: the main process creates the
// room, seals outgoing text and opens incoming packets; the renderer never
// holds a device or room key and never persists opened text. The Bot
// computer's vault device is resolved and pinned here (Safe round 2): the
// renderer only shows the fingerprint and asks for confirmation.
import { loadHostPin, saveHostPin } from './private-room-host-pin.ts'
import {
  createPrivateRoom,
  fetchRoomKey,
  hostPinDecision,
  parseVaultDevices,
  privateAtlasRequest,
  privateCapabilities,
  readRoom,
  resolveHostDevice,
  sendPacket,
  thisPrivateDevice,
} from './private-room.ts'

import type { HostDevice } from './private-room.ts'

async function device() {
  const mine = await thisPrivateDevice()

  if (!mine) throw new Error('Approve this device in the vault before a private conversation.')

  return mine
}

/**
 * The Bot computer's vault device for this vault. The computer link
 * (computer.userId + computer.deviceId) is honored when the server exposes
 * it and this screen knows the Bot runtime's device; today neither holds,
 * so resolveHostDevice applies the CLI rule (exactly one other enrolled).
 * No candidate is a visible error, never a silent pick.
 */
async function resolvedHost(): Promise<HostDevice> {
  const mine = await device()
  const devices = parseVaultDevices(await privateAtlasRequest('GET', '/vault/devices'))
  const host = resolveHostDevice(devices, mine.deviceId)

  if (!host)
    throw new Error(
      'No single enrolled vault device can host this conversation. Link the Bot computer to your vault, then try again.',
    )

  return host
}

async function announced() {
  const capabilities = await privateCapabilities(privateAtlasRequest)

  if (!capabilities.privateRooms)
    throw new Error('This server does not offer private conversations.')
}

/** The private-room IPC channels, spread into the app's (app-channels.ts). */
export const privateRoomChannels = {
  'mexerica:privateCapabilities': async () => {
    const announcedNow = await privateCapabilities(privateAtlasRequest)

    return { privateRooms: announcedNow.privateRooms }
  },
  'mexerica:privateHost': async () => {
    const host = await resolvedHost()
    const pin = await loadHostPin().catch(() => null)
    const decision = hostPinDecision(pin, host, false)

    if (decision === 'blocked')
      throw new Error(
        'The Bot computer vault device changed since you confirmed it. Private conversations are blocked.',
      )

    return {
      deviceId: host.deviceId,
      name: host.name,
      fingerprint: host.fingerprint,
      needsConfirmation: decision === 'needs-confirmation',
    }
  },
  'mexerica:privateCreate': async (
    _e: unknown,
    botSessionId: string,
    confirmed: boolean,
  ): Promise<{ room: string }> => {
    if (typeof botSessionId !== 'string' || !botSessionId)
      throw new Error('A private conversation needs a Bot.')

    await announced()
    const host = await resolvedHost()
    const pin = await loadHostPin().catch(() => null)
    const decision = hostPinDecision(pin, host, confirmed)

    if (decision === 'blocked')
      throw new Error(
        'The Bot computer vault device changed since you confirmed it. Private conversations are blocked.',
      )
    if (decision === 'needs-confirmation')
      throw new Error('Confirm the Bot computer fingerprint before starting.')

    if (!pin) await saveHostPin({ deviceId: host.deviceId, fingerprint: host.fingerprint })

    const { roomId } = await createPrivateRoom(
      privateAtlasRequest,
      await device(),
      botSessionId,
      host,
    )

    return { room: roomId }
  },
  'mexerica:privateSend': async (
    _e: unknown,
    room: string,
    text: string,
  ): Promise<{ ok: true }> => {
    if (typeof room !== 'string' || !room || typeof text !== 'string' || !text.trim())
      throw new Error('A private message needs a room and text.')

    const mine = await device()

    await sendPacket(
      privateAtlasRequest,
      room,
      await fetchRoomKey(privateAtlasRequest, room, mine),
      mine.deviceId,
      'user',
      text,
    )

    return { ok: true }
  },
  'mexerica:privateRead': async (_e: unknown, room: string, after: number) => {
    if (
      typeof room !== 'string' ||
      !room ||
      typeof after !== 'number' ||
      !Number.isSafeInteger(after) ||
      after < 0
    )
      throw new Error('A private read needs a room and a position.')

    const mine = await device()

    return readRoom(
      privateAtlasRequest,
      room,
      await fetchRoomKey(privateAtlasRequest, room, mine),
      after,
      mine.deviceId,
    )
  },
}
