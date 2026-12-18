// Private conversations (MEP-396 pilot) IPC: the main process creates the
// room, seals outgoing text and opens incoming packets; the renderer never
// holds a device or room key and never persists opened text. The Bot
// computer's vault device is resolved and pinned here (Safe round 2): when
// it is another computer the renderer shows its fingerprint and asks once;
// when the Bot runs on this computer the room opens with this device's own
// key and there is nothing to confirm. Failures reach the renderer as a
// stable `private_*` code it shows in the person's language.
import { hostIsThisDevice } from './private-room-devices.ts'
import { asFailure, fail } from './private-room-failure.ts'
import { readRoom } from './private-room-read.ts'
import { loadHostPins, saveHostPins } from './private-room-host-pin.ts'
import {
  createPrivateRoom,
  fetchRoomKey,
  hostPinDecision,
  parseBotComputer,
  parseVaultDevices,
  pinRoom,
  privateAtlasRequest,
  privateCapabilities,
  resolveHostDevice,
  sendPacket,
  thisPrivateDevice,
} from './private-room.ts'

import type { PrivateFailure } from './private-room-failure.ts'
import type { HostDevice, HostPins } from './private-room.ts'

const guarded =
  <A extends unknown[], R>(run: (...args: A) => Promise<R>, notFound?: PrivateFailure) =>
  async (...args: A): Promise<R> => {
    try {
      return await run(...args)
    } catch (error) {
      throw asFailure(error, notFound)
    }
  }

async function device() {
  const mine = await thisPrivateDevice()

  if (!mine)
    throw fail(
      'private_no_vault_device',
      'Approve this device in the vault before a private conversation.',
    )

  return mine
}

const blocked = () =>
  fail(
    'private_host_changed',
    'The Bot computer vault device is not the one you confirmed. Private conversations are blocked.',
  )

/** What the pins say, where this computer itself hosting the Bot needs no pin at all. */
function decide(pins: HostPins, host: HostDevice, confirmed: boolean) {
  return hostIsThisDevice(host) ? 'ok' : hostPinDecision(pins, host, confirmed)
}

/**
 * The Bot computer's vault device for this vault. The Bot's runtime id
 * (when the details pane knows it) names its computer (userId + deviceId),
 * and resolveHostDevice honors the vault link for that computer when the
 * server exposes it; without a determinable link it applies the CLI rule
 * (exactly one other enrolled). No candidate is a visible error.
 */
async function resolvedHost(botRuntimeId?: string): Promise<HostDevice> {
  const mine = await device()
  const devices = parseVaultDevices(await privateAtlasRequest('GET', '/vault/devices'))
  const host = resolveHostDevice(devices, mine.deviceId, parseBotComputer(botRuntimeId))

  if (!host)
    throw fail(
      'private_no_host',
      'No single enrolled vault device can host this conversation. Link the Bot computer to your vault, then try again.',
    )

  return host
}

async function announced() {
  const capabilities = await privateCapabilities(privateAtlasRequest)

  if (!capabilities.privateRooms)
    throw fail('private_unavailable', 'This server does not offer private conversations.')
}

/** The private-room IPC channels, spread into the app's (app-channels.ts). */
export const privateRoomChannels = {
  'mexerica:privateCapabilities': async () => {
    const announcedNow = await privateCapabilities(privateAtlasRequest)

    return { privateRooms: announcedNow.privateRooms }
  },
  'mexerica:privateHost': guarded(async (_e: unknown, botRuntimeId?: string) => {
    const host = await resolvedHost(botRuntimeId)
    const pins = await loadHostPins().catch(() => ({}))
    const decision = decide(pins, host, false)

    if (decision === 'blocked') throw blocked()

    return {
      deviceId: host.deviceId,
      name: host.name,
      fingerprint: host.fingerprint,
      needsConfirmation: decision === 'needs-confirmation',
    }
  }, 'private_no_host'),
  'mexerica:privateCreate': guarded(
    async (
      _e: unknown,
      botSessionId: string,
      botRuntimeId: string | undefined,
      confirmed: boolean,
    ): Promise<{ room: string }> => {
      if (typeof botSessionId !== 'string' || !botSessionId)
        throw fail('private_failed', 'A private conversation needs a Bot.')

      await announced()
      const host = await resolvedHost(botRuntimeId)
      const pins = await loadHostPins().catch(() => ({}))
      const decision = decide(pins, host, confirmed)

      if (decision === 'blocked') throw blocked()
      if (decision === 'needs-confirmation')
        throw fail(
          'private_needs_confirmation',
          'Confirm the Bot computer fingerprint before starting.',
        )

      const { roomId } = await createPrivateRoom(
        privateAtlasRequest,
        await device(),
        botSessionId,
        host,
      )

      if (!hostIsThisDevice(host)) await saveHostPins(pinRoom(pins, host, roomId))

      return { room: roomId }
    },
    'private_no_host',
  ),
  'mexerica:privateSend': guarded(
    async (_e: unknown, room: string, text: string): Promise<{ ok: true }> => {
      if (typeof room !== 'string' || !room || typeof text !== 'string' || !text.trim())
        throw fail('private_failed', 'A private message needs a room and text.')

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
  ),
  'mexerica:privateRead': guarded(async (_e: unknown, room: string, after: number) => {
    if (
      typeof room !== 'string' ||
      !room ||
      typeof after !== 'number' ||
      !Number.isSafeInteger(after) ||
      after < 0
    )
      throw fail('private_failed', 'A private read needs a room and a position.')

    const mine = await device()

    return readRoom(
      privateAtlasRequest,
      room,
      await fetchRoomKey(privateAtlasRequest, room, mine),
      after,
      mine.deviceId,
    )
  }),
}
