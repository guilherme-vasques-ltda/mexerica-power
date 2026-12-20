// What private rooms keep, for the registry (MEP-396): the packets go with their room.
import { db } from '@/lib/db'

import { AGENT_ACCOUNTS_DATA, BOT_BRIDGE_DATA } from './bot-bridge-data'
import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const collection = (name: string) =>
  db().collection<{ _id: string } & Record<string, unknown>>(name)

const roomIds = async (filter: Record<string, unknown>) =>
  (
    await collection('mexerica_private_rooms')
      .find(filter, { projection: { roomId: 1 } })
      .toArray()
  ).map((room) => room.roomId as string)

const dropPackets = async (filter: Record<string, unknown>) => {
  const ids = await roomIds(filter)

  if (ids.length) await collection('mexerica_private_packets').deleteMany({ roomId: { $in: ids } })
}

export const PRIVATE_ROOMS_TEAM_DATA: TeamDataEntry[] = [
  BOT_BRIDGE_DATA,
  AGENT_ACCOUNTS_DATA,
  {
    collection: 'mexerica_private_rooms',
    holds:
      "Each private room's metadata and the room key wrapped for the owner's devices; the server never holds the key or any text",
    exported: false,
    why: 'A room key wrapped for a device is a credential of that device',
    eraseTeam: async (teamId) => {
      await dropPackets({ teamId: sameTeam(teamId) })
      await collection('mexerica_private_rooms').deleteMany({ teamId: sameTeam(teamId) })
    },
    eraseAccount: async (userId) => {
      await dropPackets({ ownerId: userId })
      await collection('mexerica_private_rooms').deleteMany({ ownerId: userId })
    },
  },
  {
    collection: 'mexerica_private_packets',
    holds:
      'Sealed private-room packets, opaque to the server; a packet names only its room and sender device',
    exported: false,
    why: 'A sealed packet belongs to the room that opened it, not the team ZIP',
    eraseTeam: (teamId) => dropPackets({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => dropPackets({ ownerId: userId }),
  },
]
