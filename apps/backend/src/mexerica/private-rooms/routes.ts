// Private rooms (MEP-396), announced on /mexerica-private/capabilities; an old
// server answers 404. A room is its owner's alone: nobody else, a team admin
// included, opens it, its keys or its packets. Only sealed packets travel here,
// so nothing under this prefix ever sees text.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/access'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { AppError } from '@/lib/errors'
import { requireAuth } from '@/middleware/auth/core'

import {
  appendPacket,
  createPrivateRoom,
  listRoomKeys,
  ownedRoom,
  packetsAfter,
  roomView,
} from './store'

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

/** Only a person signed in to an app; a CLI token, a bot or a run token cannot. */
function personOnly(c: Context<{ Variables: AuthVariables }>) {
  if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun'))
    throw new AppError(403, 'private_room_person_only', 'Only the person can do this')
}

const wrappedKey = z
  .object({ deviceId: z.string().min(1).max(128), wrapped: z.string().min(1).max(256) })
  .strict()

const createRoomBody = z
  .object({
    botSessionId: z.string().min(1).max(128),
    hostDeviceId: z.string().min(1).max(128).optional(),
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
  if (!bot?.teamId || !isBot(bot) || bot.userId !== userId) return null
  // No computer on the bot means no host can ever open a packet; it is no room.
  const hostDeviceId = bot.runtimeId ? parseLocalRuntimeId(bot.runtimeId)?.deviceId : undefined

  return hostDeviceId ? { teamId: bot.teamId, runtimeDeviceId: hostDeviceId } : null
}

const liveDeps: PrivateRoomDeps = {
  settings: () => config.mexericaPrivateRooms,
  bot: liveBot,
}

/** The signed-in routes, mounted under /mexerica-private. */
export function createPrivateRoomRoutes(deps: Partial<PrivateRoomDeps> = {}) {
  const { settings, bot } = { ...liveDeps, ...deps }
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('*', requireAuth)

  app.get('/capabilities', (c) => c.json(privateRoomCapabilities(settings())))

  const ready = () => {
    const current = settings()

    if (!current.enabled) unavailable()

    return current
  }

  app.post('/rooms', async (c) => {
    personOnly(c)
    const current = ready()
    const userId = c.get('userId')
    const body = parsed(createRoomBody, await json(c))
    const found = await bot(body.botSessionId, userId)

    if (!found) return negative()
    const owned = found

    const hostDeviceId = body.hostDeviceId ?? owned.runtimeDeviceId

    if (hostDeviceId !== owned.runtimeDeviceId) return negative()

    const devices = new Set(body.keys.map((key) => key.deviceId))

    if (devices.size !== body.keys.length || !devices.has(hostDeviceId)) return negative()

    const room = await createPrivateRoom({
      ownerId: userId,
      teamId: owned.teamId,
      botSessionId: body.botSessionId,
      hostDeviceId,
      keys: body.keys,
    })

    return c.json(roomView(room), 201)
  })

  app.get('/rooms/:id/keys', async (c) => {
    ready()

    return c.json({ keys: await listRoomKeys(c.req.param('id') ?? '', c.get('userId')) })
  })

  app.post('/rooms/:id/packets', async (c) => {
    personOnly(c)
    const current = ready()
    const room = await ownedRoom(c.req.param('id') ?? '', c.get('userId'))
    const body = parsed(packetBody, await json(c))

    if (body.packet.length > current.maxPacketKb * 1024)
      throw new AppError(413, 'private_packet_too_large', 'Packet is too large')

    const doc = await appendPacket(
      room,
      { senderDeviceId: body.senderDeviceId, packet: body.packet, kind: body.kind ?? 'user' },
      current.maxPackets,
    )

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
    const room = await ownedRoom(c.req.param('id') ?? '', c.get('userId'))
    const after = Number(c.req.query('after') ?? 0)

    if (!Number.isSafeInteger(after) || after < 0)
      throw new AppError(400, 'invalid_request', 'Invalid request')

    return c.json({ packets: await packetsAfter(room.roomId, after) })
  })

  return app
}
