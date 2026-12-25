import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fingerprint, generateDeviceKey, publicKeyFromPrivate } from '../vault/crypto.ts'

import { PrivateRoomDeviceStream, withPrivateRoom } from './private-room-device.ts'
import { hostIsThisDevice } from './private-room-devices.ts'
import { readRoom } from './private-room-read.ts'
import {
  HOST_NOT_WIRED,
  MAX_FRAME,
  createPrivateRoom,
  openMessage,
  openRoomKey,
  parsePrivateCapabilities,
  hostPinDecision,
  migrateHostPins,
  parseBotComputer,
  parseVaultDevices,
  pinRoom,
  resolveHostDevice,
  sealMessage,
  sendPacket,
  wrapRoomKey,
} from './private-room.ts'

import type { PrivateDevice, PrivateRequest } from './private-room.ts'

const ROOM = '3f2504e0-4f89-41d3-9a97-182210c6f461'
const OTHER_ROOM = '7c9e6679-7425-40de-944b-e07a310e8d64'

/** The CLI vault vector (crypto.test.ts): private key 0x11 x 32, item key 0x22 x 32. */
const CLI_PRIVATE = Buffer.alloc(32, 0x11)
const CLI_PUBLIC = 'e06Qm75//kTEZaIgA31gjuNYl9Me+XLwf3SJLLD3PxM='

/** Common v3 vector: wrap info is the item-key prefix + roomId (empty AAD), payload raw. */
const VECTOR_ROOM = '00000000-0000-4000-8000-000000000001'
const VECTOR_WRAPPED =
  'bR43paL+8kld0RMozB3o5AGrAlHn/BuC4NxOaZtCkQwJfFy8T3vP3bdnHqMaKqPo4V7ctGHs3aIYl5aW9c1mL9kVC2VIAP4mIJc2oad+QnE='
const VECTOR_SEALED =
  '5FVdXyAk/Vx/AfztTZyhZT64vg++V7a38cbNqFXi6eUmDq1UWVf6SqR0JIQjRY+Pba9WZEIRaNCpeFHSVByy'
const VECTOR_TEXT = 'conversa privada — vetor comum v3'

function device(id: string, seed: number): PrivateDevice {
  const key = Buffer.alloc(32, seed)

  return { deviceId: id, privateKey: key, publicKey: publicKeyFromPrivate(key) }
}

/** Sends the frames once the stream opens and collects what it answers until it closes. */
async function run(
  keySource: (room: string) => Promise<Buffer | null>,
  frames: unknown[],
  agent: (text: string, room: string) => Promise<string> = () =>
    Promise.reject(new Error('no agent running')),
) {
  const stream = new PrivateRoomDeviceStream(keySource, agent)
  const answers: Record<string, unknown>[] = []

  await new Promise<void>((resolve) => {
    stream.addEventListener('message', ({ data }) => {
      answers.push(JSON.parse(String(data)) as Record<string, unknown>)
    })
    stream.addEventListener('close', () => resolve())
    stream.addEventListener('open', () => {
      for (const frame of frames)
        stream.send(typeof frame === 'string' ? frame : JSON.stringify(frame))
    })
  })

  return { answers, readyState: stream.readyState }
}

test('fixed CLI-vector devices round-trip the room key, sealed between two devices', () => {
  const mine: PrivateDevice = {
    deviceId: 'me',
    privateKey: CLI_PRIVATE,
    publicKey: Buffer.from(CLI_PUBLIC, 'base64'),
  }
  const other = device('bot', 0x33)
  const roomKey = Buffer.alloc(32, 0x22)

  // The key wrapped for the CLI-vector device opens only there, bound to this room.
  const wrappedForMe = wrapRoomKey(roomKey, ROOM, CLI_PUBLIC)

  assert.deepEqual(openRoomKey(wrappedForMe, ROOM, mine), roomKey)
  assert.throws(() => openRoomKey(wrappedForMe, OTHER_ROOM, mine))
  assert.throws(() => openRoomKey(wrappedForMe, ROOM, other))

  // A packet sealed by one device opens on the other, same room key above.
  const packet = sealMessage(roomKey, ROOM, 'olá, bot')

  assert.equal(openMessage(roomKey, ROOM, packet), 'olá, bot')

  // Common v3 vector: the wrapped key and raw-text packet open as-is, and
  // another roomId (different info) is rejected.
  assert.deepEqual(openRoomKey(VECTOR_WRAPPED, VECTOR_ROOM, mine), roomKey)
  assert.throws(() => openRoomKey(VECTOR_WRAPPED, OTHER_ROOM, mine))
  assert.throws(() => openMessage(roomKey, OTHER_ROOM, VECTOR_SEALED))
  assert.equal(openMessage(roomKey, VECTOR_ROOM, VECTOR_SEALED), VECTOR_TEXT)
  assert.equal(
    openMessage(roomKey, VECTOR_ROOM, sealMessage(roomKey, VECTOR_ROOM, VECTOR_TEXT)),
    VECTOR_TEXT,
  )

  // Fresh vault devices do the same, and the wrap is room-bound.
  const fresh = generateDeviceKey()
  const freshDevice: PrivateDevice = {
    deviceId: 'fresh',
    privateKey: fresh.privateKey,
    publicKey: fresh.publicKey,
  }
  const freshKey = Buffer.alloc(32, 7)

  assert.deepEqual(
    openRoomKey(wrapRoomKey(freshKey, ROOM, fresh.publicKey.toString('base64')), ROOM, freshDevice),
    freshKey,
  )
  // v3: the roomId rides in the info — the old v2 AAD name fails.
  assert.throws(() => openRoomKey(wrappedForMe, `mexerica-private/${ROOM}`, mine))
})

test('an altered packet, or a packet from another room, is rejected', () => {
  const key = Buffer.alloc(32, 9)
  const sealed = sealMessage(key, ROOM, 'segredo')

  const tampered = Buffer.from(sealed, 'base64')

  tampered[tampered.length - 20] ^= 0xff
  assert.throws(() => openMessage(key, ROOM, tampered.toString('base64')))
  assert.throws(() => openMessage(key, OTHER_ROOM, sealed))
  assert.throws(() => openMessage(Buffer.alloc(32, 8), ROOM, sealed))
})

test('capabilities only announce when the server says so', () => {
  assert.deepEqual(parsePrivateCapabilities({}), { privateRooms: false })
  assert.deepEqual(parsePrivateCapabilities(null), { privateRooms: false })
  assert.deepEqual(parsePrivateCapabilities({ privateRooms: true }), { privateRooms: true })
  assert.deepEqual(parsePrivateCapabilities({ privateRooms: false }), { privateRooms: false })
})

test('the host is the one vault device linked to the Bot computer, this one included — never a silent pick', () => {
  const raw = (devices: unknown[]) => parseVaultDevices({ devices })
  const twoOthers = raw([
    { id: 'me', name: 'This desktop', publicKey: CLI_PUBLIC, state: 'enrolled' },
    { id: 'bot', name: 'Bot box', publicKey: CLI_PUBLIC, state: 'enrolled' },
    { id: 'phone', name: 'Other phone', publicKey: CLI_PUBLIC, state: 'enrolled' },
  ])

  // Two others and no determinable link: blocked, never enrolled[0].
  assert.equal(resolveHostDevice(twoOthers, 'me'), null)
  assert.equal(resolveHostDevice([], 'me'), null)

  // The cause of "Room not found": with the Bot on this computer, the one other
  // enrolled device (a phone, unlinked) was picked, and the server refused it.
  // An unlinked device never hosts now, with or without the Bot computer.
  const onlyOther = raw([
    { id: 'me', name: 'This desktop', publicKey: CLI_PUBLIC, state: 'enrolled' },
    { id: 'phone', name: 'iPhone', publicKey: CLI_PUBLIC, state: 'enrolled' },
    { id: 'waiting', name: 'Pending', publicKey: CLI_PUBLIC, state: 'pending' },
  ])

  assert.equal(resolveHostDevice(onlyOther, 'me'), null)
  assert.equal(resolveHostDevice(onlyOther, 'me', { deviceId: 'mac-1', userId: 'owner-1' }), null)

  // This desktop linked to the Bot's computer: it hosts, as itself.
  const thisComputer = raw([
    {
      id: 'me',
      name: 'This desktop',
      publicKey: CLI_PUBLIC,
      state: 'enrolled',
      computerLink: { userId: 'owner-1', deviceId: 'mac-1' },
    },
    { id: 'phone', name: 'iPhone', publicKey: CLI_PUBLIC, state: 'enrolled' },
  ])

  assert.deepEqual(
    resolveHostDevice(thisComputer, 'me', { deviceId: 'mac-1', userId: 'owner-1' }),
    {
      deviceId: 'me',
      name: 'This desktop',
      fingerprint: fingerprint(Buffer.from(CLI_PUBLIC, 'base64')),
      publicKey: CLI_PUBLIC,
      via: 'this-device',
    },
  )
  // Without the Bot computer named, nothing is picked.
  assert.equal(resolveHostDevice(thisComputer, 'me'), null)

  // The true link wins over another enrolled device when determinable.
  const linked = raw([
    { id: 'me', name: 'This desktop', publicKey: CLI_PUBLIC, state: 'enrolled' },
    { id: 'phone', name: 'Other phone', publicKey: CLI_PUBLIC, state: 'enrolled' },
    {
      id: 'bot',
      name: 'Bot box',
      publicKey: CLI_PUBLIC,
      state: 'enrolled',
      computer: { userId: 'owner-1', deviceId: 'runtime-9' },
    },
  ])
  const botComputer = { deviceId: 'runtime-9', userId: 'owner-1' }

  assert.equal(resolveHostDevice(linked, 'me', botComputer)?.via, 'computer-link')
  assert.equal(resolveHostDevice(linked, 'me', botComputer)?.deviceId, 'bot')
  // Links exposed but none for this computer/owner: blocked, no fallback pick.
  assert.equal(
    resolveHostDevice(linked, 'me', { deviceId: 'runtime-9', userId: 'someone-else' }),
    null,
  )
  assert.equal(resolveHostDevice(linked, 'me', { deviceId: 'other-box', userId: 'owner-1' }), null)
})

test('the Bot computer comes from its runtime id, and the link is used when present', () => {
  assert.deepEqual(parseBotComputer('local_owner-1_runtime-9'), {
    userId: 'owner-1',
    deviceId: 'runtime-9',
  })
  assert.deepEqual(parseBotComputer('local_owner-1_runtime-9_codex'), {
    userId: 'owner-1',
    deviceId: 'runtime-9',
  })
  assert.deepEqual(
    parseBotComputer('local_owner-1_runtime-9_grok_123e4567-e89b-12d3-a456-426614174000'),
    { userId: 'owner-1', deviceId: 'runtime-9' },
  )
  assert.equal(parseBotComputer(undefined), undefined)
  assert.equal(parseBotComputer('runtime-9'), undefined)
  assert.equal(parseBotComputer('local_only-one-segment'), undefined)
  assert.equal(parseBotComputer('local_a_b_c_d_e'), undefined)

  const linked = parseVaultDevices({
    devices: [
      { id: 'me', name: 'This desktop', publicKey: CLI_PUBLIC, state: 'enrolled' },
      { id: 'phone', name: 'Phone', publicKey: CLI_PUBLIC, state: 'enrolled' },
      {
        id: 'bot',
        name: 'Bot box',
        publicKey: CLI_PUBLIC,
        state: 'enrolled',
        computer: { userId: 'owner-1', deviceId: 'runtime-9' },
      },
    ],
  })
  const botComputer = parseBotComputer('local_owner-1_runtime-9')

  // With the Bot computer named, the linked device wins over the other enrolled.
  assert.equal(resolveHostDevice(linked, 'me', botComputer)?.deviceId, 'bot')
  assert.equal(resolveHostDevice(linked, 'me', botComputer)?.via, 'computer-link')
  // Without it, nothing is picked.
  assert.equal(resolveHostDevice(linked, 'me'), null)

  // A newer server sends `computer` as a flag and the link as `computerLink`.
  const flagged = parseVaultDevices({
    devices: [
      { id: 'me', name: 'This desktop', publicKey: CLI_PUBLIC, state: 'enrolled' },
      { id: 'phone', name: 'Phone', publicKey: CLI_PUBLIC, state: 'enrolled', computer: false },
      {
        id: 'bot',
        name: 'Bot box',
        publicKey: CLI_PUBLIC,
        state: 'enrolled',
        computer: true,
        computerLink: { userId: 'owner-1', deviceId: 'runtime-9' },
      },
    ],
  })

  assert.equal(resolveHostDevice(flagged, 'me', botComputer)?.deviceId, 'bot')
  assert.equal(resolveHostDevice(flagged, 'me', botComputer)?.via, 'computer-link')
})

test('pins record their rooms, but a different host deviceId blocks in any room', () => {
  const hostA = {
    deviceId: 'bot-a',
    name: 'Bot A',
    fingerprint: 'AAAA-BBBB',
    publicKey: CLI_PUBLIC,
    via: 'computer-link' as const,
  }
  const hostB = { ...hostA, deviceId: 'bot-b', name: 'Bot B', fingerprint: 'CCCC-DDDD' }

  assert.equal(hostPinDecision({}, hostA), 'needs-confirmation')
  const shown = { deviceId: hostA.deviceId, fingerprint: hostA.fingerprint }

  assert.equal(hostPinDecision({}, hostA, shown), 'ok')
  // The person confirmed the key they were shown; a key or device swapped in
  // before the room key is wrapped does not match, so it asks again, never ok.
  assert.equal(
    hostPinDecision({}, { ...hostA, fingerprint: 'EEEE-FFFF' }, shown),
    'needs-confirmation',
  )
  assert.equal(hostPinDecision({}, { ...hostA, deviceId: 'bot-z' }, shown), 'needs-confirmation')

  // Host A pinned for room-1: records accumulate per room for that host...
  const pins = pinRoom(pinRoom({}, hostA, 'room-1'), hostA, 'room-3')

  assert.deepEqual(pins, { 'bot-a': { fingerprint: 'AAAA-BBBB', roomIds: ['room-1', 'room-3'] } })
  assert.equal(hostPinDecision(pins, hostA), 'ok')

  // ...but a second host (different deviceId) blocks, in any room, with no
  // confirmation path: adding another Bot computer is a later explicit action.
  assert.equal(hostPinDecision(pins, hostB), 'blocked')
  assert.equal(
    hostPinDecision(pins, hostB, { deviceId: hostB.deviceId, fingerprint: hostB.fingerprint }),
    'blocked',
  )

  // Same host, fingerprint changed: blocked too, confirmation or not.
  assert.equal(
    hostPinDecision(
      pins,
      { ...hostA, fingerprint: 'XXXX-YYYY' },
      { deviceId: hostA.deviceId, fingerprint: 'XXXX-YYYY' },
    ),
    'blocked',
  )
})

test('the legacy single pin migrates to that host record, rooms unknown', () => {
  const pins = migrateHostPins({ deviceId: 'bot-a', fingerprint: 'AAAA-BBBB' })

  assert.deepEqual(pins, { 'bot-a': { fingerprint: 'AAAA-BBBB', roomIds: [] } })
  assert.equal(
    hostPinDecision(pins, { deviceId: 'bot-a', fingerprint: 'AAAA-BBBB' } as never),
    'ok',
  )
  assert.deepEqual(migrateHostPins(null), {})
  assert.deepEqual(migrateHostPins({ version: 2, hosts: pins }), pins)
})

test('create, send and read over a fake server that speaks contract v2', async () => {
  const me = device('me', 0x44)
  const bot = device('bot', 0x55)
  const storedKeys = new Map<string, { deviceId: string; wrapped: string }[]>()
  const storedPackets = new Map<
    string,
    { seq: number; senderDeviceId: string; packet: string; kind: string }[]
  >()
  const seenBodies: string[] = []
  let createBody: Record<string, unknown> = {}
  let packetBody: Record<string, unknown> = {}

  const fake: PrivateRequest = async (method, path, body) => {
    seenBodies.push(JSON.stringify(body ?? null))
    if (method === 'GET' && path === '/mexerica-private/capabilities') return { privateRooms: true }
    if (method === 'POST' && path === '/mexerica-private/rooms') {
      createBody = body as Record<string, unknown>
      const { roomId, keys } = body as {
        roomId: string
        keys: { deviceId: string; wrapped: string }[]
      }

      storedKeys.set(roomId, keys)
      storedPackets.set(roomId, [])

      return {
        roomId,
        ownerId: 'owner-1',
        teamId: 'team-1',
        botSessionId: (body as { botSessionId: string }).botSessionId,
        hostDeviceId: 'runtime-1',
        hostVaultDeviceId: (body as { hostVaultDeviceId: string }).hostVaultDeviceId,
        keys,
        createdAt: '2026-12-11T00:00:00.000Z',
      }
    }
    const match = /^\/mexerica-private\/rooms\/([^/]+)\/(keys|packets)(\?.*)?$/.exec(path)!

    if (method === 'GET' && match[2] === 'keys') return { keys: storedKeys.get(match[1]) ?? [] }
    if (method === 'POST' && match[2] === 'packets') {
      packetBody = body as Record<string, unknown>
      const packet = body as { senderDeviceId: string; packet: string; kind: string }
      const list = storedPackets.get(match[1])!

      list.push({ seq: list.length + 1, ...packet })

      return { seq: list.length, ...packet, createdAt: '2026-12-11T00:00:00.000Z' }
    }
    if (method === 'GET' && match[2] === 'packets') {
      const after = Number(new URL(`http://x${path}`).searchParams.get('after') ?? 0)

      return {
        packets: (storedPackets.get(match[1]) ?? [])
          .filter((item) => item.seq > after)
          .map((item) => ({ ...item, createdAt: '2026-12-11T00:00:00.000Z' })),
      }
    }
    throw new Error(`unexpected ${method} ${path}`)
  }

  const host = resolveHostDevice(
    parseVaultDevices({
      devices: [
        {
          id: 'me',
          name: 'This desktop',
          publicKey: me.publicKey.toString('base64'),
          state: 'enrolled',
        },
        {
          id: 'bot',
          name: 'Bot box',
          publicKey: bot.publicKey.toString('base64'),
          state: 'enrolled',
          computerLink: { userId: 'owner-1', deviceId: 'runtime-1' },
        },
      ],
    }),
    'me',
    { userId: 'owner-1', deviceId: 'runtime-1' },
  )!

  const { roomId, key } = await createPrivateRoom(fake, me, 'bot-session-1', host)

  assert.match(roomId, /^[0-9a-f-]{36}$/)
  assert.deepEqual(
    {
      botSessionId: createBody?.botSessionId,
      hostVaultDeviceId: createBody?.hostVaultDeviceId,
      keyOwners: (createBody?.keys as { deviceId: string }[]).map((entry) => entry.deviceId),
    },
    { botSessionId: 'bot-session-1', hostVaultDeviceId: 'bot', keyOwners: ['me', 'bot'] },
  )
  // The host's wrapped key opens for the bot under exactly the roomId (v2 AAD).
  const botWrapped = storedKeys.get(roomId)!.find((entry) => entry.deviceId === 'bot')!

  assert.deepEqual(openRoomKey(botWrapped.wrapped, roomId, bot), key)
  assert.throws(() => openRoomKey(botWrapped.wrapped, `mexerica-private/${roomId}`, bot))

  await sendPacket(fake, roomId, key, 'me', 'user', 'não conte a ninguém')
  assert.equal(packetBody?.senderDeviceId, 'me')
  assert.equal(packetBody?.kind, 'user')

  const read = await readRoom(fake, roomId, key, 0, 'me')

  assert.deepEqual(read.messages, [{ role: 'user', text: 'não conte a ninguém' }])
  // nextAfter is the last seq itself (the server returns seq > after).
  assert.equal(read.nextAfter, 1)
  assert.equal(read.bad, 0)

  // The host's reply (kind host, sender = bot device) shows on the next read.
  await sendPacket(fake, roomId, key, 'bot', 'host', 'resposta selada')
  const followUp = await readRoom(fake, roomId, key, read.nextAfter, 'me')

  assert.deepEqual(followUp.messages, [{ role: 'assistant', text: 'resposta selada' }])
  assert.equal(followUp.nextAfter, 2)
  // Nothing the server was sent for packets contains the text in clear.
  assert.ok(!seenBodies.join(' ').includes('não conte'))
})

test('with the Bot on this computer the room holds only this device key, and the kind says who spoke', async () => {
  const me = device('me', 0x45)
  let createBody: { keys: { deviceId: string; wrapped: string }[]; hostVaultDeviceId: string } = {
    keys: [],
    hostVaultDeviceId: '',
  }
  const packets: { seq: number; senderDeviceId: string; packet: string; kind: string }[] = []
  const fake: PrivateRequest = async (method, path, body) => {
    if (method === 'POST' && path === '/mexerica-private/rooms') {
      createBody = body as typeof createBody

      return { roomId: (body as { roomId: string }).roomId }
    }
    if (method === 'POST') {
      const packet = body as { senderDeviceId: string; packet: string; kind: string }

      packets.push({ seq: packets.length + 1, ...packet })

      return {}
    }
    if (method === 'GET' && path.includes('/packets')) return { packets }
    throw new Error(`unexpected ${method} ${path}`)
  }
  const host = resolveHostDevice(
    parseVaultDevices({
      devices: [
        {
          id: 'me',
          name: 'This Mac',
          publicKey: me.publicKey.toString('base64'),
          state: 'enrolled',
          computerLink: { userId: 'owner-1', deviceId: 'mac-1' },
        },
        { id: 'phone', name: 'iPhone', publicKey: CLI_PUBLIC, state: 'enrolled' },
      ],
    }),
    'me',
    parseBotComputer('local_owner-1_mac-1'),
  )!

  assert.equal(host.via, 'this-device')
  // A pinned host from before does not block this computer hosting itself.
  assert.equal(hostIsThisDevice(host), true)

  const { roomId, key } = await createPrivateRoom(fake, me, 'bot-session-1', host)

  assert.equal(createBody.hostVaultDeviceId, 'me')
  assert.deepEqual(
    createBody.keys.map((entry) => entry.deviceId),
    ['me'],
  )
  assert.deepEqual(openRoomKey(createBody.keys[0]!.wrapped, roomId, me), key)

  await sendPacket(fake, roomId, key, 'me', 'user', 'oi')
  await sendPacket(fake, roomId, key, 'me', 'host', 'olá!')
  await sendPacket(fake, roomId, key, 'me', 'host', HOST_NOT_WIRED)
  const read = await readRoom(fake, roomId, key, 0, 'me')

  assert.deepEqual(read.messages, [
    { role: 'user', text: 'oi' },
    { role: 'assistant', text: 'olá!' },
    { role: 'assistant', text: '', unavailable: true },
  ])
})

test('the host opens the packet, asks the agent and seals the reply back', async () => {
  const key = Buffer.alloc(32, 0x66)
  const packet = sealMessage(key, ROOM, 'pergunta')

  const { answers } = await run(
    async () => key,
    [{ t: 'private', room: ROOM, packet }],
    async (text) => `resposta a: ${text}`,
  )

  assert.equal(answers.length, 1)
  assert.equal(answers[0]?.t, 'private')
  assert.equal(answers[0]?.room, ROOM)
  assert.equal(openMessage(key, ROOM, answers[0]?.packet), 'resposta a: pergunta')
})

test('without an agent the host seals the not-wired text; bad packets get no answer', async () => {
  const key = Buffer.alloc(32, 0x77)
  const good = sealMessage(key, ROOM, 'oi')

  const unwired = await run(async () => key, [{ t: 'private', room: ROOM, packet: good }])

  assert.equal(
    openMessage(key, ROOM, unwired.answers[0]?.packet),
    'host privado ainda não ligado ao agente',
  )

  // Tampered or another room's packet: silence (the stream still closes at the end).
  const otherRoom = sealMessage(key, OTHER_ROOM, 'oi')
  const tampered = Buffer.from(good, 'base64')

  tampered[tampered.length - 20] ^= 0xff
  for (const packet of [otherRoom, tampered.toString('base64')]) {
    const { answers } = await run(async () => key, [{ t: 'private', room: ROOM, packet }])

    assert.deepEqual(answers, [])
  }
  // No key for this device: silence too.
  const noKey = await run(async () => null, [{ t: 'private', room: ROOM, packet: good }])

  assert.deepEqual(noKey.answers, [])
})

test('the stream refuses a frame larger than ours and unknown frames', async () => {
  const key = Buffer.alloc(32, 0x11)

  const big = await run(async () => key, ['x'.repeat(MAX_FRAME + 1)])

  assert.deepEqual(big.answers, [])
  assert.equal(big.readyState, 3)

  const unknown = await run(async () => key, [{ t: 'other', room: ROOM, packet: 'x' }])

  assert.deepEqual(unknown.answers, [])
  assert.equal(unknown.readyState, 3)
})

test('the computer announces that it reads private rooms', () => {
  assert.deepEqual(withPrivateRoom(() => ({ agents: {} }))(), {
    agents: {},
    privateRoomHost: true,
  })
})
