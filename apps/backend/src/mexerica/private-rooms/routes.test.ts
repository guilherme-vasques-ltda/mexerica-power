import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import type { MexericaPrivateRoomsSettings } from '@/config/mexerica-private-rooms'

const OWNER = '64b5f1c2e4b0a1d2c3e4f5a6'
const OTHER = '64b5f1c2e4b0a1d2c3e4f5a7'
const TEAM = 'team-1'
const HOST = 'host-dev'
let memory = portabilityDb()
let enabled = true

useDb({ db: () => memory as never })
useIdentity({
  authenticateToken: async (token) => ({
    user: { id: token === 'other-token' ? OTHER : OWNER },
    sessionId: 'sign-in',
  }),
})

const settings = (): MexericaPrivateRoomsSettings => ({
  enabled,
  maxPacketKb: 256,
  maxPackets: 100000,
})

const routes = new Hono()
  .route(
    '/mexerica-private',
    (await import('./routes')).createPrivateRoomRoutes({
      settings,
      bot: async (sessionId, userId) =>
        sessionId === 'bot-1' && userId === OWNER ? { teamId: TEAM, runtimeDeviceId: HOST } : null,
    }),
  )
  .onError(errorHandler)

beforeEach(() => {
  memory = portabilityDb()
  enabled = true
})

const call = (path: string, init: RequestInit & { token?: string } = {}) => {
  const { token = 'owner-token', ...rest } = init

  return routes.request(path, {
    ...rest,
    headers: { Authorization: `Bearer ${token}`, ...(rest.headers ?? {}) },
  })
}

const createRoom = async (token = 'owner-token') => {
  const response = await call('/mexerica-private/rooms', {
    method: 'POST',
    token,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      botSessionId: 'bot-1',
      keys: [
        { deviceId: HOST, wrapped: 'd3JhcHBlZA==' },
        { deviceId: 'phone-1', wrapped: 'd3JhcHBlZA==' },
      ],
    }),
  })

  return { response, body: (await response.json()) as { roomId: string } }
}

test('capabilities announce nothing while the flag is off', async () => {
  enabled = false

  expect(await (await call('/mexerica-private/capabilities')).json()).toEqual({})

  enabled = true

  expect(await (await call('/mexerica-private/capabilities')).json()).toEqual({
    privateRooms: true,
  })
})

test('a room is created for its owner, with metadata and wrapped keys only', async () => {
  const { response, body } = await createRoom()

  expect(response.status).toBe(201)
  expect(body.roomId).toBeTruthy()
  const rows = memory.rows('mexerica_private_rooms')

  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({
    ownerId: OWNER,
    teamId: TEAM,
    botSessionId: 'bot-1',
    hostDeviceId: HOST,
  })
  expect(Object.keys(rows[0]!).sort()).toEqual(
    [
      '_id',
      'botSessionId',
      'createdAt',
      'hostDeviceId',
      'keys',
      'ownerId',
      'roomId',
      'teamId',
    ].sort(),
  )
})

test('someone else cannot create a room for a bot that is not theirs', async () => {
  const { response } = await createRoom('other-token')

  expect(response.status).toBe(404)
  expect(memory.rows('mexerica_private_rooms')).toHaveLength(0)
})

test('keys and packets answer as if the room did not exist for anyone else', async () => {
  const { body } = await createRoom()

  const keys = await call(`/mexerica-private/rooms/${body.roomId}/keys`, { token: 'other-token' })
  const packets = await call(`/mexerica-private/rooms/${body.roomId}/packets`, {
    token: 'other-token',
  })

  expect(keys.status).toBe(404)
  expect(packets.status).toBe(404)
})

test('packets get a growing seq, read back after a number, and hold no text', async () => {
  const { body } = await createRoom()
  const sealed = Buffer.from('selado-opaco').toString('base64')

  for (const packet of [sealed, sealed]) {
    const response = await call(`/mexerica-private/rooms/${body.roomId}/packets`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ senderDeviceId: 'phone-1', packet }),
    })

    expect(response.status).toBe(201)
  }

  const listed = (await (
    await call(`/mexerica-private/rooms/${body.roomId}/packets?after=1`)
  ).json()) as { packets: { seq: number }[] }

  expect(listed.packets.map((row) => row.seq)).toEqual([2])
  const all = (await (await call(`/mexerica-private/rooms/${body.roomId}/packets`)).json()) as {
    packets: { seq: number }[]
  }

  expect(all.packets.map((row) => row.seq)).toEqual([1, 2])
  const rows = memory.rows('mexerica_private_packets')

  expect(rows.map((row) => row.packet)).toEqual([sealed, sealed])
  expect(rows.map((row) => row.kind)).toEqual(['user', 'user'])
  // Nothing but the opaque packet and its routing fields: no text anywhere.
  for (const row of rows)
    expect(Object.keys(row).sort()).toEqual(
      ['_id', 'createdAt', 'kind', 'packet', 'roomId', 'senderDeviceId', 'seq'].sort(),
    )
  expect(memory.rows('mexerica_private_packets')).toHaveLength(2)
})
