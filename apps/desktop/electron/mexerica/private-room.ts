// Private conversations (MEP-396, pilot): one person and one bot, text only.
// The server keeps sealed packets (base64) and the room key wrapped per
// device; it never sees text. Each room has a random 32-byte key, wrapped per
// device with the vault's HPKE wrap (electron/vault/crypto.ts) bound to the
// room name, and packets are sealed with that key under the same name, so a
// packet sealed for one room does not open in another. The device private
// key and every opened room key stay in this process (main); the renderer
// only receives opened text and asks main to seal.
//
// Backend contract (built in parallel, branch brand/private-rooms-backend):
// GET /mexerica-private/capabilities, POST /mexerica-private/rooms,
// GET /mexerica-private/rooms/:id/keys, POST /mexerica-private/rooms/:id/packets,
// GET /mexerica-private/rooms/:id/packets?after=N. Responses are read
// tolerantly (bare array or a named field) while that branch is in flight.
import { randomBytes, randomUUID } from 'node:crypto'

import {
  MAX_VALUE,
  open,
  publicKeyFromPrivate,
  seal,
  unwrap,
  validName,
  wrap,
} from '../vault/crypto.ts'

export type PrivateRole = 'user' | 'assistant'
export type PrivateMessage = { role: PrivateRole; text: string }
export type PrivateDevice = { deviceId: string; privateKey: Buffer; publicKey: Buffer }
export type WrapTarget = { deviceId: string; publicKey: string }
export type PrivateCapabilities = { privateRooms: boolean; devices: WrapTarget[] }
export type PrivateRead = { messages: PrivateMessage[]; nextAfter: number; bad: number }

/** A frame larger than this is not one of ours (bot-storage-device.ts sets the same bound). */
export const MAX_FRAME = 300 * 1024

const freshNoPrivate = (): PrivateCapabilities => ({ privateRooms: false, devices: [] })

/** The name a room's key and packets are bound to: the room id, so another room's packet fails. */
export const roomName = (room: string) => `mexerica-private/${room}`

export const validRoom = (room: unknown): room is string =>
  typeof room === 'string' && validName(room)

export function sealMessage(key: Buffer, room: string, role: PrivateRole, text: string): string {
  const plain = Buffer.from(JSON.stringify({ role, text }), 'utf-8')

  if (plain.length > MAX_VALUE) throw new Error('private message is too large')

  return seal(key, roomName(room), plain)
}

export function openMessage(key: Buffer, room: string, packet: unknown): PrivateMessage {
  if (typeof packet !== 'string' || packet.length > MAX_FRAME)
    throw new Error('private packet is not ours')

  const value = JSON.parse(open(key, roomName(room), packet).toString('utf-8')) as {
    role?: unknown
    text?: unknown
  }

  if (
    (value.role !== 'user' && value.role !== 'assistant') ||
    typeof value.text !== 'string' ||
    Buffer.byteLength(value.text, 'utf-8') > MAX_VALUE
  )
    throw new Error('private packet content is not ours')

  return { role: value.role, text: value.text }
}

/** This computer's vault device; its private key never leaves main. */
export async function thisPrivateDevice(): Promise<PrivateDevice | null> {
  const { loadDevice } = await import('../vault/vault.ts')
  const stored = await loadDevice().catch(() => null)

  if (!stored?.deviceId || !stored.privateKey) return null
  const privateKey = Buffer.from(stored.privateKey, 'base64')

  if (privateKey.length !== 32) return null

  return { deviceId: stored.deviceId, privateKey, publicKey: publicKeyFromPrivate(privateKey) }
}

export function wrapRoomKey(key: Buffer, room: string, publicKey: string): string {
  const to = Buffer.from(publicKey, 'base64')

  if (to.length !== 32) throw new Error('a device public key is 32 bytes')

  return wrap(key, roomName(room), to)
}

export function openRoomKey(wrapped: string, room: string, device: PrivateDevice): Buffer {
  return unwrap(wrapped, roomName(room), device.privateKey)
}

export type PrivateRequest = (method: string, path: string, body?: unknown) => Promise<unknown>

// Loaded on use, so the tunnel's index.ts does not pull the account modules in.
export const privateAtlasRequest: PrivateRequest = async (method, path, body) => {
  const { call } = await import('../atlas/client.ts')

  return body === undefined ? call<unknown>(method, path) : call<unknown>(method, path, body)
}

const record = (raw: unknown): Record<string, unknown> =>
  typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}

function listOf(raw: unknown, ...fields: string[]): unknown[] {
  if (Array.isArray(raw)) return raw
  const body = record(raw)

  for (const field of fields) if (Array.isArray(body[field])) return body[field] as unknown[]

  return []
}

function wrapTargets(raw: unknown): WrapTarget[] {
  const targets: WrapTarget[] = []

  for (const item of listOf(raw, 'devices')) {
    const device = record(item)
    const deviceId = device.deviceId ?? device.id
    const publicKey = device.publicKey

    if (
      typeof deviceId === 'string' &&
      deviceId &&
      typeof publicKey === 'string' &&
      Buffer.from(publicKey, 'base64').length === 32
    )
      targets.push({ deviceId, publicKey })
  }

  return targets
}

/** What the server announces; an old server (404 or {}) reads as no private rooms. */
export function parsePrivateCapabilities(raw: unknown): PrivateCapabilities {
  const body = record(raw)
  const announced =
    body.private === true || body.privateRooms === true || body.mexericaPrivate === true

  return announced ? { privateRooms: true, devices: wrapTargets(raw) } : freshNoPrivate()
}

export async function privateCapabilities(
  request: PrivateRequest = privateAtlasRequest,
): Promise<PrivateCapabilities> {
  try {
    return parsePrivateCapabilities(await request('GET', '/mexerica-private/capabilities'))
  } catch {
    return freshNoPrivate()
  }
}

/**
 * Creates a room: a fresh key wrapped for this device and for each of
 * `alsoWrapFor` (the bot computer's device, when the server announces its
 * public key). The client picks the room id because the wrap binds the key
 * to the room name; a server that assigns its own id cannot be answered to.
 */
export async function createPrivateRoom(
  request: PrivateRequest,
  device: PrivateDevice,
  alsoWrapFor: WrapTarget[] = [],
): Promise<{ room: string; key: Buffer }> {
  const room = randomUUID()
  const key = randomBytes(32)
  const targets = [
    { deviceId: device.deviceId, publicKey: device.publicKey.toString('base64') },
    ...alsoWrapFor.filter((target) => target.deviceId !== device.deviceId),
  ]
  const keys = targets.map((target) => ({
    deviceId: target.deviceId,
    wrapped: wrapRoomKey(key, room, target.publicKey),
  }))
  const created = record(await request('POST', '/mexerica-private/rooms', { id: room, keys }))
  const assigned = typeof created.id === 'string' ? created.id : room

  if (assigned !== room)
    throw new Error(
      'the server assigned its own room id; a key wrapped for this room cannot follow',
    )

  return { room, key }
}

type WrappedKey = { deviceId: string; wrapped: string }

function parseKeys(raw: unknown): WrappedKey[] {
  const keys: WrappedKey[] = []

  for (const item of listOf(raw, 'keys')) {
    const entry = record(item)
    const wrapped = entry.wrapped ?? entry.wrappedKey

    if (typeof entry.deviceId === 'string' && typeof wrapped === 'string')
      keys.push({ deviceId: entry.deviceId, wrapped })
  }

  return keys
}

/** This device's wrapped room key from the server, opened here and nowhere else. */
export async function fetchRoomKey(
  request: PrivateRequest,
  room: string,
  device: PrivateDevice,
): Promise<Buffer> {
  const keys = parseKeys(
    await request('GET', `/mexerica-private/rooms/${encodeURIComponent(room)}/keys`),
  )
  const mine = keys.find((entry) => entry.deviceId === device.deviceId)

  if (!mine) throw new Error('this room is not shared with this device')

  return openRoomKey(mine.wrapped, room, device)
}

export async function sendPacket(
  request: PrivateRequest,
  room: string,
  key: Buffer,
  role: PrivateRole,
  text: string,
): Promise<void> {
  await request('POST', `/mexerica-private/rooms/${encodeURIComponent(room)}/packets`, {
    packet: sealMessage(key, room, role, text),
  })
}

type PacketItem = { packet: string; seq?: number }

function parsePackets(raw: unknown): PacketItem[] {
  const items: PacketItem[] = []

  for (const item of listOf(raw, 'packets')) {
    if (typeof item === 'string') items.push({ packet: item })
    else {
      const entry = record(item)

      if (typeof entry.packet === 'string')
        items.push({
          packet: entry.packet,
          ...(typeof entry.seq === 'number' ? { seq: entry.seq } : {}),
        })
    }
  }

  return items
}

/** Packets after `after`, opened; one that does not open is counted, never shown. */
export async function readRoom(
  request: PrivateRequest,
  room: string,
  key: Buffer,
  after: number,
): Promise<PrivateRead> {
  const items = parsePackets(
    await request(
      'GET',
      `/mexerica-private/rooms/${encodeURIComponent(room)}/packets?after=${String(after)}`,
    ),
  )
  const messages: PrivateMessage[] = []
  let bad = 0

  for (const item of items) {
    try {
      messages.push(openMessage(key, room, item.packet))
    } catch {
      bad += 1
    }
  }
  const seqs = items.flatMap((item) => (item.seq === undefined ? [] : [item.seq]))

  return {
    messages,
    nextAfter:
      seqs.length === items.length && seqs.length ? Math.max(...seqs) + 1 : after + items.length,
    bad,
  }
}
