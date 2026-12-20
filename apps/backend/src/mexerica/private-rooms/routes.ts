// Private rooms (MEP-396), announced on /mexerica-private/capabilities; an old
// server answers 404. A room is its owner's alone: nobody else, a team admin
// included, opens it, its keys or its packets. Only sealed packets travel here,
// so nothing under this prefix ever sees text.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { AppError } from '@/lib/errors'
import { errorTelemetryProperties, logEvent } from '@/lib/observability'
import { listVaultDevices } from '@/lib/vault'
import { botLike } from '@/mexerica/berga/full-access'
import { requireAuth } from '@/middleware/auth/core'

import { dispatchPrivatePacket } from './dispatch'
import {
  appendPacket,
  createPrivateRoom,
  listRoomKeys,
  ownedRoom,
  packetsAfter,
  roomView,
} from './store'

import type { PrivateRoomDoc } from './store'
import type { MexericaPrivateRoomsSettings } from '@/config/mexerica-private-rooms'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

export type PrivateRoomDeps = {
  settings: () => MexericaPrivateRoomsSettings
  /** The caller's own bot, and the team it lives in; anything else is not found. */
  bot: (
    sessionId: string,
    userId: string,
  ) => Promise<{ teamId: string; runtimeDeviceId: string } | null>
  /** The owner's vault devices; the host's must be enrolled and linked to the bot's computer. */
  vaultDevices: (
    userId: string,
  ) => Promise<{ id: string; state: string; computer?: { userId: string; deviceId: string } }[]>
  /** Hands the person's sealed packet to the bot's computer and returns its sealed answer. */
  deliver: (room: PrivateRoomDoc, packet: string) => Promise<string>
}

/** What this server supports, present only when on: an old app reads none of it. */
export function privateRoomCapabilities(settings: Pick<MexericaPrivateRoomsSettings, 'enabled'>) {
  return settings.enabled ? { privateRooms: true } : {}
}

const negative = () => {
  throw new AppError(404, 'not_found', 'Room not found')
}

const unavailable = (): never => {
  throw new AppError(404, 'mexerica_private_rooms_disabled', 'This server does not support this')
}

async function json(c: Context): Promise<unknown> {
  try {
    return (await c.req.json()) as unknown
  } catch {
    throw new AppError(400, 'invalid_request', 'Invalid request')
  }
}

function parsed<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)

  if (!result.success) throw new AppError(400, 'invalid_request', 'Invalid request')

  return result.data
}

/**
 * A signed-in person: an app session, or the owner's own personal CLI token —
 * the CLI creates rooms too. An agent/run token, and a bot's CLI token, are
 * never a person here, whatever else they may do.
 */
function personOnly(c: Context<{ Variables: AuthVariables }>) {
  const cliToken = c.get('cliToken')

  if (c.get('agentRun') || cliToken?.kind === 'agent' || cliToken?.botSessionId)
    throw new AppError(403, 'private_room_person_only', 'Only the person can do this')
  if (!c.get('sessionId') && cliToken?.kind !== 'personal')
    throw new AppError(403, 'private_room_person_only', 'Only the person can do this')
}

const wrappedKey = z
  .object({ deviceId: z.string().min(1).max(128), wrapped: z.string().min(1).max(256) })
  .strict()

const createRoomBody = z
  .object({
    // The room id binds the wrapped key and every packet (the vault's AAD).
    roomId: z.string().uuid().optional(),
    botSessionId: z.string().min(1).max(128),
    // The vault device on the bot's computer that opens packets; the runtime
    // device id is never sent by the client, it comes from the bot.
    hostVaultDeviceId: z.string().min(1).max(128),
    keys: z.array(wrappedKey).min(1).max(50),
  })
  .strict()

const packetBody = z
  .object({
    senderDeviceId: z.string().min(1).max(128),
    // Checked against the server's limit after parsing; this is only the floor.
    packet: z
      .string()
      .min(1)
      .max(8 * 1024 * 1024),
    kind: z.enum(['user', 'host']).default('user'),
  })
  .strict()

const liveBot: PrivateRoomDeps['bot'] = async (sessionId, userId) => {
  const bot = await getConversationBySessionId(sessionId)

  // The bot itself and its team: a bot is its owner's alone, so a team admin
  // opening another person's bot gets the same answer as a missing one.
  if (!bot?.teamId || !botLike(bot) || bot.userId !== userId) return null
  // No computer on the bot, or one that is not the owner's own, means no host can
  // ever open a packet; it is no room. The runtime's owner is part of its id.
  const ref = bot.runtimeId ? parseLocalRuntimeId(bot.runtimeId) : undefined
  const hostDeviceId = ref?.userId === userId ? ref.deviceId : undefined

  return hostDeviceId ? { teamId: bot.teamId, runtimeDeviceId: hostDeviceId } : null
}

const liveDeps: PrivateRoomDeps = {
  settings: () => config.mexericaPrivateRooms,
  bot: liveBot,
  deliver: (room, packet) =>
    dispatchPrivatePacket(room.ownerId, room.teamId, room.hostDeviceId, room.roomId, packet),
  vaultDevices: async (userId) =>
    (await listVaultDevices(userId)).map(({ id, state, computerLink }) => ({
      id,
      state,
      ...(computerLink ? { computer: computerLink } : {}),
    })),
}

/** The signed-in routes, mounted under /mexerica-private. */
export function createPrivateRoomRoutes(deps: Partial<PrivateRoomDeps> = {}) {
  const { settings, bot, vaultDevices, deliver } = { ...liveDeps, ...deps }
  const app = new Hono<{ Variables: AuthVariables }>()

  // The person's packet goes to the bot's computer, and its sealed answer is
  // kept as the host's packet, read back like any other. An answer that does
  // not come, or does not fit, leaves nothing: the app tells the person.
  const relay = async (room: PrivateRoomDoc, packet: string) => {
    try {
      const answer = await deliver(room, packet)
      const current = settings()

      if (!answer || answer.length > current.maxPacketKb * 1024) return
      await appendPacket(
        room,
        { senderDeviceId: room.hostVaultDeviceId, packet: answer, kind: 'host' },
        current.maxPackets,
      )
    } catch (error) {
      logEvent('warn', 'mexerica.private_room.relay_failed', errorTelemetryProperties(error))
    }
  }

  app.use('*', requireAuth)

  app.get('/capabilities', (c) => c.json(privateRoomCapabilities(settings())))

  const ready = () => {
    const current = settings()

    if (!current.enabled) unavailable()

    return current
  }

  app.post('/rooms', async (c) => {
    ready()
    personOnly(c)
    const userId = c.get('userId')
    const body = parsed(createRoomBody, await json(c))
    const found = await bot(body.botSessionId, userId)

    if (!found) return negative()
    const owned = found

    const devices = new Set(body.keys.map((key) => key.deviceId))

    if (devices.size !== body.keys.length || !devices.has(body.hostVaultDeviceId)) return negative()

    // The host key must belong to an enrolled vault device of the owner linked
    // to this bot's own computer: a wrapped key for a device the vault does
    // not know, one floating free, or one tied to someone else's computer
    // opens nothing on the bot's computer.
    const host = (await vaultDevices(userId)).some(
      (device) =>
        device.id === body.hostVaultDeviceId &&
        device.state === 'enrolled' &&
        device.computer?.userId === userId &&
        device.computer?.deviceId === owned.runtimeDeviceId,
    )

    if (!host) return negative()

    const room = await createPrivateRoom({
      roomId: body.roomId,
      ownerId: userId,
      teamId: owned.teamId,
      botSessionId: body.botSessionId,
      hostDeviceId: owned.runtimeDeviceId,
      hostVaultDeviceId: body.hostVaultDeviceId,
      keys: body.keys,
    })

    return c.json(roomView(room), 201)
  })

  app.get('/rooms/:id/keys', async (c) => {
    ready()
    personOnly(c)

    return c.json({ keys: await listRoomKeys(c.req.param('id') ?? '', c.get('userId')) })
  })

  app.post('/rooms/:id/packets', async (c) => {
    const current = ready()

    personOnly(c)
    const room = await ownedRoom(c.req.param('id') ?? '', c.get('userId'))
    const body = parsed(packetBody, await json(c))

    // The sender must be a device the room's key was wrapped for, and only the
    // host vault device may send a packet as the host's answer: the server
    // stores both fields as given, so they are checked against the room here.
    const senderKnown = room.keys.some((key) => key.deviceId === body.senderDeviceId)
    const kindKnown = body.kind !== 'host' || body.senderDeviceId === room.hostVaultDeviceId

    if (!senderKnown || !kindKnown)
      throw new AppError(403, 'private_room_sender_forbidden', 'Sender is not part of this room')

    if (body.packet.length > current.maxPacketKb * 1024)
      throw new AppError(413, 'private_packet_too_large', 'Packet is too large')

    const doc = await appendPacket(
      room,
      { senderDeviceId: body.senderDeviceId, packet: body.packet, kind: body.kind ?? 'user' },
      current.maxPackets,
    )

    if (doc.kind === 'user') void relay(room, doc.packet)

    return c.json(
      {
        seq: doc.seq,
        senderDeviceId: doc.senderDeviceId,
        packet: doc.packet,
        kind: doc.kind,
        createdAt: doc.createdAt.toISOString(),
      },
      201,
    )
  })

  app.get('/rooms/:id/packets', async (c) => {
    ready()
    personOnly(c)
    const room = await ownedRoom(c.req.param('id') ?? '', c.get('userId'))
    const after = Number(c.req.query('after') ?? 0)

    if (!Number.isSafeInteger(after) || after < 0)
      throw new AppError(400, 'invalid_request', 'Invalid request')

    return c.json({ packets: await packetsAfter(room.roomId, after) })
  })

  return app
}
