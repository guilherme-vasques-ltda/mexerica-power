// Private rooms (MEP-396): what the server keeps for a conversation only its
// owner's devices can open. Metadata, the room key wrapped for each approved
// device (the vault's HPKE format, `keys: { deviceId, wrapped }`) and sealed
// packets as opaque base64 — never text and never the room key itself.
import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { Collection } from 'mongodb'

export type PrivateRoomKey = { deviceId: string; wrapped: string }
// 'user' travels to the bot's computer; 'host' comes back from it.
export type PrivatePacketKind = 'user' | 'host'

export type PrivateRoomDoc = {
  _id: string
  roomId: string
  ownerId: string
  teamId: string
  botSessionId: string
  hostDeviceId: string
  keys: PrivateRoomKey[]
  createdAt: Date
}

export type PrivatePacketDoc = {
  _id: string
  roomId: string
  seq: number
  senderDeviceId: string
  packet: string
  kind: PrivatePacketKind
  createdAt: Date
}

export const privateRooms = (): Collection<PrivateRoomDoc> =>
  db().collection('mexerica_private_rooms')
export const privatePackets = (): Collection<PrivatePacketDoc> =>
  db().collection('mexerica_private_packets')

export async function setupPrivateRoomIndexes(): Promise<void> {
  await Promise.all([
    privateRooms().createIndex({ roomId: 1 }, { unique: true }),
    privateRooms().createIndex({ ownerId: 1, createdAt: 1 }),
    privatePackets().createIndex({ roomId: 1, seq: 1 }, { unique: true }),
  ])
}

export function roomView(room: PrivateRoomDoc) {
  return {
    roomId: room.roomId,
    ownerId: room.ownerId,
    teamId: room.teamId,
    botSessionId: room.botSessionId,
    hostDeviceId: room.hostDeviceId,
    keys: room.keys,
    createdAt: room.createdAt.toISOString(),
  }
}

export type NewPrivateRoom = {
  ownerId: string
  teamId: string
  botSessionId: string
  hostDeviceId: string
  keys: PrivateRoomKey[]
}

export async function createPrivateRoom(input: NewPrivateRoom): Promise<PrivateRoomDoc> {
  const doc: PrivateRoomDoc = {
    _id: randomUUID(),
    roomId: randomUUID(),
    ownerId: input.ownerId,
    teamId: input.teamId,
    botSessionId: input.botSessionId,
    hostDeviceId: input.hostDeviceId,
    keys: input.keys,
    createdAt: new Date(),
  }

  await privateRooms().insertOne(doc)

  return doc
}

/** The room, or nothing: a room nobody owns answers as if it did not exist. */
export async function ownedRoom(roomId: string, ownerId: string): Promise<PrivateRoomDoc> {
  const room = await privateRooms().findOne({ roomId, ownerId })

  if (!room) throw new AppError(404, 'not_found', 'Room not found')

  return room
}

export async function listRoomKeys(roomId: string, ownerId: string): Promise<PrivateRoomKey[]> {
  return (await ownedRoom(roomId, ownerId)).keys
}

export type NewPrivatePacket = {
  senderDeviceId: string
  packet: string
  kind: PrivatePacketKind
}

/**
 * Appends one sealed packet with the next number in the room. The room row is
 * the lock: claiming the number and inserting are not atomic, so two writers
 * can race for one seq — the loser retries instead of overwriting anything.
 */
export async function appendPacket(
  room: PrivateRoomDoc,
  input: NewPrivatePacket,
  maxPackets: number,
): Promise<PrivatePacketDoc> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const last = await privatePackets()
      .find({ roomId: room.roomId }, { projection: { seq: 1 } })
      .sort({ seq: -1 })
      .toArray()
      .then((rows) => rows[0] ?? null)

    if (last && last.seq >= maxPackets)
      throw new AppError(409, 'private_room_full', 'This room already holds the most packets')

    const doc: PrivatePacketDoc = {
      _id: randomUUID(),
      roomId: room.roomId,
      seq: (last?.seq ?? 0) + 1,
      senderDeviceId: input.senderDeviceId,
      packet: input.packet,
      kind: input.kind,
      createdAt: new Date(),
    }

    try {
      await privatePackets().insertOne(doc)
      return doc
    } catch (error) {
      if ((error as { code?: number }).code !== 11000 || attempt === 7) throw error
    }
  }
  throw new Error('unreachable')
}

export async function packetsAfter(roomId: string, after: number) {
  const docs = await privatePackets()
    .find({ roomId, seq: { $gt: after } })
    .sort({ seq: 1 })
    .toArray()

  return docs.map((doc) => ({
    seq: doc.seq,
    senderDeviceId: doc.senderDeviceId,
    packet: doc.packet,
    kind: doc.kind,
    createdAt: doc.createdAt.toISOString(),
  }))
}
