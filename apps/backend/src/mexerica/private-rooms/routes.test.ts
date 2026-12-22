import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import type { MexericaPrivateRoomsSettings } from '@/config/mexerica-private-rooms'

const OWNER = '64b5f1c2e4b0a1d2c3e4f5a6'
const OTHER = '64b5f1c2e4b0a1d2c3e4f5a7'
const TEAM = 'team-1'
/** The bot's runtime device id, from its runtimeId: the dispatch target. */
const HOST = 'host-dev'
/** The owner's enrolled vault device on that computer: a different id space. */
const VAULT_HOST = 'vault-host-1'
const CLIENT_ROOM = '123e4567-e89b-42d3-a456-426614174000'
let memory = portabilityDb()
let enabled = true
let maxPackets = 100000
/** Whose computer the bot's runtimeId names; the owner's, unless a test says otherwise. */
let runtimeOwner = OWNER
/** The computer the host vault device is linked to; the bot's own, unless a test says otherwise. */
let vaultLink: { userId: string; deviceId: string } | undefined = { userId: OWNER, deviceId: HOST }
let vaultState = 'enrolled'
/** What the bot's computer answers; off unless a test says otherwise. */
let hostAnswer: () => Promise<string> = async () => {
  throw new Error('offline')
}
let delivered: { room: string; hostDeviceId: string; packet: string }[] = []

useDb({ db: () => memory as never })
useAgentDb({
  getConversationBySessionId: async (sessionId) =>
    sessionId === 'bot-1'
      ? {
          userId: OWNER,
          teamId: TEAM,
          kind: 'dm',
          avatar: 'bot-avatar',
          runtimeId: `local_${runtimeOwner}_${HOST}`,
        }
      : null,
})
useIdentity({
  authenticateToken: async (token) => {
    if (token === 'cli-token')
      return {
        user: { id: OWNER },
        cliToken: { id: 'cli-1', kind: 'personal' as const, name: 'terminal' },
      }
    if (token === 'agent-token') return { user: { id: OWNER }, agentRun: true as const }

    return {
      user: { id: token === 'other-token' ? OTHER : OWNER },
      sessionId: 'sign-in',
    }
  },
})

const settings = (): MexericaPrivateRoomsSettings => ({
  enabled,
  maxPacketKb: 256,
  maxPackets,
})

const routes = new Hono()
  .route(
    '/mexerica-private',
    (await import('./routes')).createPrivateRoomRoutes({
      settings,
      vaultDevices: async (userId) =>
        userId === OWNER ? [{ id: VAULT_HOST, state: vaultState, computer: vaultLink }] : [],
      deliver: async (room, packet) => {
        delivered.push({ room: room.roomId, hostDeviceId: room.hostDeviceId, packet })

        return hostAnswer()
      },
    }),
  )
  .onError(errorHandler)

beforeEach(() => {
  memory = portabilityDb()
  enabled = true
  maxPackets = 100000
  runtimeOwner = OWNER
  vaultLink = { userId: OWNER, deviceId: HOST }
  vaultState = 'enrolled'
  hostAnswer = async () => {
    throw new Error('offline')
  }
  delivered = []
})

const call = (path: string, init: RequestInit & { token?: string } = {}) => {
  const { token = 'owner-token', ...rest } = init
  const headers = new Headers(rest.headers)

  headers.set('Authorization', `Bearer ${token}`)

  return routes.request(path, { ...rest, headers })
}

const createRoom = async (
  token = 'owner-token',
  extra: Record<string, unknown> = {},
  keys: { deviceId: string; wrapped: string }[] = [
    { deviceId: VAULT_HOST, wrapped: 'd3JhcHBlZA==' },
    { deviceId: 'phone-1', wrapped: 'd3JhcHBlZA==' },
  ],
) => {
  const response = await call('/mexerica-private/rooms', {
    method: 'POST',
    token,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      botSessionId: 'bot-1',
      hostVaultDeviceId: VAULT_HOST,
      keys,
      ...extra,
    }),
  })

  return { response, body: (await response.json()) as { roomId: string } }
}

test('creation rechecks the host enrollment and the signed-in owner on each request', async () => {
  const authorized = await createRoom()

  expect(authorized.response.status).toBe(201)
  vaultState = 'pending'
  const pending = await createRoom()

  vaultState = 'enrolled'
  const changedAccount = await createRoom('other-token')

  for (const refused of [pending, changedAccount]) {
    expect(refused.response.status).toBe(404)
    expect(refused.body).not.toHaveProperty('roomId')
  }
  expect(pending.body).toEqual(changedAccount.body)
  expect(delivered).toEqual([])
})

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
    hostVaultDeviceId: VAULT_HOST,
  })
  expect(Object.keys(rows[0]!).sort((a, b) => a.localeCompare(b))).toEqual(
    [
      '_id',
      'botSessionId',
      'createdAt',
      'hostDeviceId',
      'hostVaultDeviceId',
      'keys',
      'ownerId',
      'roomId',
      'teamId',
    ].sort((a, b) => a.localeCompare(b)),
  )
})

test('the client room id is honoured, and both host ids come back', async () => {
  const { response, body } = await createRoom('owner-token', { roomId: CLIENT_ROOM })

  expect(response.status).toBe(201)
  expect(body.roomId).toBe(CLIENT_ROOM)
  expect(body).toMatchObject({ hostDeviceId: HOST, hostVaultDeviceId: VAULT_HOST })
  expect(memory.rows('mexerica_private_rooms')[0]).toMatchObject({ roomId: CLIENT_ROOM })
})

test('a host vault device the vault does not know enrols no room', async () => {
  const { response } = await createRoom('owner-token', { hostVaultDeviceId: 'vault-unknown' }, [
    { deviceId: 'vault-unknown', wrapped: 'd3JhcHBlZA==' },
    { deviceId: 'phone-1', wrapped: 'd3JhcHBlZA==' },
  ])

  expect(response.status).toBe(404)
  expect(memory.rows('mexerica_private_rooms')).toHaveLength(0)
})

test('a host vault device with no wrapped key in the room enrols no room', async () => {
  const { response } = await createRoom('owner-token', {}, [
    { deviceId: 'phone-1', wrapped: 'd3JhcHBlZA==' },
  ])

  expect(response.status).toBe(404)
  expect(memory.rows('mexerica_private_rooms')).toHaveLength(0)
})

test('an enrolled host vault device not linked to the bot computer enrols no room', async () => {
  for (const link of [
    undefined,
    { userId: OTHER, deviceId: HOST },
    { userId: OWNER, deviceId: 'other-pc' },
  ]) {
    vaultLink = link
    const { response } = await createRoom()

    expect(response.status).toBe(404)
  }
  expect(memory.rows('mexerica_private_rooms')).toHaveLength(0)
})

test('a bot whose runtime computer is not the owner enrols no room', async () => {
  runtimeOwner = OTHER

  const { response } = await createRoom()

  expect(response.status).toBe(404)
  expect(memory.rows('mexerica_private_rooms')).toHaveLength(0)
})

test('the owner CLI token creates a room; a run token does not', async () => {
  const { response } = await createRoom('cli-token')

  expect(response.status).toBe(201)
  expect(memory.rows('mexerica_private_rooms')).toHaveLength(1)

  const refused = await createRoom('agent-token')

  expect(refused.response.status).toBe(403)
  expect(memory.rows('mexerica_private_rooms')).toHaveLength(1)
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

test('a run token reads neither keys nor packets', async () => {
  const { body } = await createRoom()

  const keys = await call(`/mexerica-private/rooms/${body.roomId}/keys`, { token: 'agent-token' })
  const packets = await call(`/mexerica-private/rooms/${body.roomId}/packets`, {
    token: 'agent-token',
  })

  expect(keys.status).toBe(403)
  expect(packets.status).toBe(403)
})

test('only a wrapped device may send, and only the host vault device as host', async () => {
  const { body } = await createRoom()
  const sealed = Buffer.from('selado-opaco').toString('base64')
  const post = (senderDeviceId: string, kind?: string) =>
    call(`/mexerica-private/rooms/${body.roomId}/packets`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ senderDeviceId, packet: sealed, ...(kind ? { kind } : {}) }),
    })

  expect((await post('device-unknown')).status).toBe(403)
  expect((await post('phone-1', 'host')).status).toBe(403)
  expect((await post(VAULT_HOST, 'host')).status).toBe(201)
  expect(memory.rows('mexerica_private_packets')).toMatchObject([{ kind: 'host' }])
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
    expect(Object.keys(row).sort((a, b) => a.localeCompare(b))).toEqual(
      ['_id', 'createdAt', 'kind', 'packet', 'roomId', 'senderDeviceId', 'seq'].sort((a, b) =>
        a.localeCompare(b),
      ),
    )
  expect(memory.rows('mexerica_private_packets')).toHaveLength(2)
})

test('past the room cap the packet is dropped again and the room answers 409', async () => {
  maxPackets = 1
  const { body } = await createRoom()
  const sealed = Buffer.from('selado-opaco').toString('base64')
  const post = () =>
    call(`/mexerica-private/rooms/${body.roomId}/packets`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ senderDeviceId: 'phone-1', packet: sealed }),
    })

  expect((await post()).status).toBe(201)
  expect((await post()).status).toBe(409)
  expect(memory.rows('mexerica_private_packets').map((row) => row.seq)).toEqual([1])
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

test('the room for a bot on this same computer holds one key, for that device', async () => {
  const { response } = await createRoom('owner-token', {}, [
    { deviceId: VAULT_HOST, wrapped: 'd3JhcHBlZA==' },
  ])

  expect(response.status).toBe(201)
})

test("a person's packet goes to the bot's computer and its sealed answer is kept as the host's", async () => {
  const { body } = await createRoom()
  const sealed = Buffer.from('pergunta-selada').toString('base64')
  const answer = Buffer.from('resposta-selada').toString('base64')

  hostAnswer = async () => answer
  const response = await call(`/mexerica-private/rooms/${body.roomId}/packets`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ senderDeviceId: 'phone-1', packet: sealed }),
  })

  expect(response.status).toBe(201)
  await settle()
  expect(delivered).toEqual([{ room: body.roomId, hostDeviceId: HOST, packet: sealed }])
  const listed = (await (
    await call(`/mexerica-private/rooms/${body.roomId}/packets?after=1`)
  ).json()) as { packets: { seq: number; kind: string; senderDeviceId: string; packet: string }[] }

  expect(listed.packets).toMatchObject([
    { seq: 2, kind: 'host', senderDeviceId: VAULT_HOST, packet: answer },
  ])
})

test('a host packet is never sent back to the host', async () => {
  const { body } = await createRoom()

  hostAnswer = async () => 'eco'
  await call(`/mexerica-private/rooms/${body.roomId}/packets`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ senderDeviceId: VAULT_HOST, packet: 'aG9zdA==', kind: 'host' }),
  })
  await settle()

  expect(delivered).toHaveLength(0)
  expect(memory.rows('mexerica_private_packets')).toHaveLength(1)
})

test('an offline computer or an answer past the limit leaves only the person packet', async () => {
  const { body } = await createRoom()
  const post = () =>
    call(`/mexerica-private/rooms/${body.roomId}/packets`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ senderDeviceId: 'phone-1', packet: 'cGVyZ3VudGE=' }),
    })

  expect((await post()).status).toBe(201)
  hostAnswer = async () => 'x'.repeat(256 * 1024 + 1)
  expect((await post()).status).toBe(201)
  await settle()

  expect(delivered).toHaveLength(2)
  expect(memory.rows('mexerica_private_packets').map((row) => row.kind)).toEqual(['user', 'user'])
})
