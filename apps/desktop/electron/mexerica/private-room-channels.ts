// Private conversations (MEP-396 pilot) IPC: the main process creates the
// room, seals outgoing text and opens incoming packets; the renderer never
// holds a device or room key and never persists opened text.
import {
  createPrivateRoom,
  fetchRoomKey,
  privateAtlasRequest,
  privateCapabilities,
  readRoom,
  sendPacket,
  thisPrivateDevice,
} from './private-room.ts'

async function device() {
  const mine = await thisPrivateDevice()

  if (!mine) throw new Error('Approve this device in the vault before a private conversation.')

  return mine
}

async function roomKey(room: string) {
  return fetchRoomKey(privateAtlasRequest, room, await device())
}

/** The private-room IPC channels, spread into the app's (app-channels.ts). */
export const privateRoomChannels = {
  'mexerica:privateCapabilities': async () => {
    const announced = await privateCapabilities(privateAtlasRequest)

    return { privateRooms: announced.privateRooms }
  },
  'mexerica:privateCreate': async (
    _e: unknown,
    botSessionId: string,
  ): Promise<{ room: string }> => {
    if (typeof botSessionId !== 'string' || !botSessionId)
      throw new Error('A private conversation needs a Bot.')

    const announced = await privateCapabilities(privateAtlasRequest)

    if (!announced.privateRooms)
      throw new Error('This server does not offer private conversations.')

    const { roomId } = await createPrivateRoom(privateAtlasRequest, await device(), botSessionId)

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

    return readRoom(privateAtlasRequest, room, await roomKey(room), after)
  },
}
