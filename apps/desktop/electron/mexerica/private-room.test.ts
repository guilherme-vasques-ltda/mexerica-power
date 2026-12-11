import assert from 'node:assert/strict'
import { test } from 'node:test'

import { generateDeviceKey, publicKeyFromPrivate } from '../vault/crypto.ts'

import {
  MAX_FRAME,
  createPrivateRoom,
  openMessage,
  openRoomKey,
  parsePrivateCapabilities,
  readRoom,
  roomName,
  sealMessage,
  sendPacket,
  wrapRoomKey,
} from './private-room.ts'
import { PrivateRoomDeviceStream, withPrivateRoom } from './private-room-device.ts'

import type { PrivateDevice, PrivateRequest } from './private-room.ts'

const ROOM = 'room-1'
const OTHER_ROOM = 'room-2'

/** The CLI vault vector (crypto.test.ts): private key 0x11 x 32, item key 0x22 x 32. */
const CLI_PRIVATE = Buffer.alloc(32, 0x11)
const CLI_PUBLIC = 'e06Qm75//kTEZaIgA31gjuNYl9Me+XLwf3SJLLD3PxM='

function device(id: string, seed: number): PrivateDevice {
  const key = Buffer.alloc(32, seed)

  return { deviceId: id, privateKey: key, publicKey: publicKeyFromPrivate(key) }
}

/** Sends the frames once the stream opens and collects what it answers until it closes. */
async function run(
  keySource: (room: string) => Promise<Buffer | null>,
  frames: unknown[],
  agent?: (text: string, room: string) => Promise<string>,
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
  const packet = sealMessage(roomKey, ROOM, 'user', 'olá, bot')

  assert.deepEqual(openMessage(roomKey, ROOM, packet), { role: 'user', text: 'olá, bot' })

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
  assert.equal(roomName(ROOM), 'mexerica-private/room-1')
})

test('an altered packet, or a packet from another room, is rejected', () => {
  const key = Buffer.alloc(32, 9)
  const sealed = sealMessage(key, ROOM, 'user', 'segredo')

  const tampered = Buffer.from(sealed, 'base64')

  tampered[tampered.length - 20] ^= 0xff
  assert.throws(() => openMessage(key, ROOM, tampered.toString('base64')))
  assert.throws(() => openMessage(key, OTHER_ROOM, sealed))
  assert.throws(() => openMessage(Buffer.alloc(32, 8), ROOM, sealed))
})

test('capabilities only announce when the server says so', () => {
  assert.deepEqual(parsePrivateCapabilities({}), { privateRooms: false, devices: [] })
  assert.deepEqual(parsePrivateCapabilities(null), { privateRooms: false, devices: [] })
  assert.deepEqual(parsePrivateCapabilities({ private: true }), {
    privateRooms: true,
    devices: [],
  })
  assert.deepEqual(
    parsePrivateCapabilities({
      privateRooms: true,
      devices: [{ id: 'bot-1', publicKey: CLI_PUBLIC }],
    }),
    { privateRooms: true, devices: [{ deviceId: 'bot-1', publicKey: CLI_PUBLIC }] },
  )
})

test('create, send and read over a fake server that only ever sees sealed packets', async () => {
  const me = device('me', 0x44)
  const bot = device('bot', 0x55)
  const storedKeys = new Map<string, { deviceId: string; wrapped: string }[]>()
  const storedPackets = new Map<string, string[]>()
  const seenBodies: string[] = []

  const fake: PrivateRequest = async (method, path, body) => {
    seenBodies.push(JSON.stringify(body ?? null))
    if (method === 'GET' && path === '/mexerica-private/capabilities')
      return {
        privateRooms: true,
        devices: [{ deviceId: 'bot', publicKey: bot.publicKey.toString('base64') }],
      }
    if (method === 'POST' && path === '/mexerica-private/rooms') {
      const { id, keys } = body as { id: string; keys: { deviceId: string; wrapped: string }[] }

      storedKeys.set(id, keys)
      storedPackets.set(id, [])

      return { id }
    }
    const match = /^\/mexerica-private\/rooms\/([^/]+)\/(keys|packets)(\?.*)?$/.exec(path)!

    if (method === 'GET' && match[2] === 'keys') return { keys: storedKeys.get(match[1]) ?? [] }
    if (method === 'POST' && match[2] === 'packets') {
      storedPackets.get(match[1])!.push((body as { packet: string }).packet)

      return { ok: true }
    }
    if (method === 'GET' && match[2] === 'packets') {
      const after = Number(new URL(`http://x${path}`).searchParams.get('after') ?? 0)

      return { packets: storedPackets.get(match[1])!.slice(after) }
    }
    throw new Error(`unexpected ${method} ${path}`)
  }

  const { room, key } = await createPrivateRoom(fake, me, [
    { deviceId: 'bot', publicKey: bot.publicKey.toString('base64') },
  ])

  assert.equal(storedKeys.get(room)?.length, 2)
  await sendPacket(fake, room, key, 'user', 'não conte a ninguém')

  const read = await readRoom(fake, room, key, 0)

  assert.deepEqual(read.messages, [{ role: 'user', text: 'não conte a ninguém' }])
  assert.equal(read.nextAfter, 1)
  assert.equal(read.bad, 0)
  // Nothing the server was sent for packets contains the text in clear.
  assert.ok(!seenBodies.join(' ').includes('não conte'))
})

test('the host opens the packet, asks the agent and seals the reply back', async () => {
  const key = Buffer.alloc(32, 0x66)
  const packet = sealMessage(key, ROOM, 'user', 'pergunta')

  const { answers } = await run(
    async () => key,
    [{ t: 'private', room: ROOM, packet }],
    async (text) => `resposta a: ${text}`,
  )

  assert.equal(answers.length, 1)
  assert.equal(answers[0]?.t, 'private')
  assert.equal(answers[0]?.room, ROOM)
  assert.deepEqual(openMessage(key, ROOM, answers[0]?.packet), {
    role: 'assistant',
    text: 'resposta a: pergunta',
  })
})

test('without an agent the host seals the not-wired text; bad packets get no answer', async () => {
  const key = Buffer.alloc(32, 0x77)
  const good = sealMessage(key, ROOM, 'user', 'oi')

  const unwired = await run(async () => key, [{ t: 'private', room: ROOM, packet: good }])

  assert.deepEqual(openMessage(key, ROOM, unwired.answers[0]?.packet), {
    role: 'assistant',
    text: 'host privado ainda não ligado ao agente',
  })

  // Tampered or another room's packet: silence (the stream still closes at the end).
  const otherRoom = sealMessage(key, OTHER_ROOM, 'user', 'oi')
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
