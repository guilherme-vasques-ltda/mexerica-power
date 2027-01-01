// Private conversations (MEP-396, pilot): one person and one bot, text only.
// Contract v2: the server keeps sealed packets and keys wrapped per device,
// never text. Format v3: the room key (random 32 bytes) is wrapped with
// HPKE info "nuphos-vault/v1 item-key:" + roomId and empty AAD; packets keep
// the vault seal (AES-256-GCM, AAD "nuphos-vault/v1 item:" + roomId). Both bind
// the client-generated roomId, so another room's key/packet fails. Device and
// room keys stay in main; the renderer sees text only.
// Routes: GET /mexerica-private/capabilities; POST /mexerica-private/rooms
// {roomId,botSessionId,hostVaultDeviceId,keys}; GET .../rooms/:id/keys;
// POST .../rooms/:id/packets {senderDeviceId,packet,kind};
// GET .../rooms/:id/packets?after=N. Host device from GET /vault/devices.
import { randomBytes, randomUUID } from 'node:crypto'

import {
  MAX_VALUE,
  open,
  publicKeyFromPrivate,
  seal,
  unwrapWithInfo,
  validName,
  wrapWithInfo,
} from '../vault/crypto.ts'

import {
  hostPinDecision,
  migrateHostPins,
  parseVaultDevices,
  pinRoom,
  resolveHostDevice,
} from './private-room-devices.ts'

import type { HostDevice } from './private-room-devices.ts'

export type PrivateRole = 'user' | 'assistant'
/** `unavailable`: the Bot's computer could not ask its agent; the app says so in the person's language. */
export type PrivateMessage = { role: PrivateRole; text: string; unavailable?: true }
export type PrivateDevice = { deviceId: string; privateKey: Buffer; publicKey: Buffer }
export type PrivateCapabilities = { privateRooms: boolean }

export { hostPinDecision, migrateHostPins, parseVaultDevices, pinRoom, resolveHostDevice }
export type { HostDevice, HostPins, VaultDeviceInfo } from './private-room-devices.ts'
export type PrivateRead = { messages: PrivateMessage[]; nextAfter: number; bad: number }

/** What the Bot's computer seals back when it has no agent to ask (private-room-device.ts). */
export const HOST_NOT_WIRED = 'host privado ainda não ligado ao agente'

/** A frame larger than this is not one of ours (bot-storage-device.ts sets the same bound). */
export const MAX_FRAME = 300 * 1024

const freshNoPrivate = (): PrivateCapabilities => ({ privateRooms: false })

/** The Bot's computer (owner + runtime device) named by a local runtime id. */
export type BotComputer = { userId: string; deviceId: string }

/**
 * `local_<userId>_<deviceId>[_<provider>[_<instanceId>]]`, read the way the
 * backend's parseLocalRuntimeId reads it (segments only; what the runtime
 * offers beyond the device is not this flow's business).
 */
export function parseBotComputer(runtimeId: string | undefined): BotComputer | undefined {
  if (!runtimeId?.startsWith('local_')) return undefined
  const parts = runtimeId.slice('local_'.length).split('_')
  const [userId, deviceId] = parts
  const segment = /^[A-Za-z0-9-]{1,128}$/

  if (parts.length > 4 || !userId || !deviceId || !segment.test(userId) || !segment.test(deviceId))
    return undefined

  return { userId, deviceId }
}

/** A roomId is a vault name: a packet sealed for one room fails in another. */
export const validRoom = (room: unknown): room is string =>
  typeof room === 'string' && validName(room)

export type PrivateKind = 'user' | 'host'

/** The payload is the raw UTF-8 text; the role comes from kind/senderDeviceId. */
export function sealMessage(key: Buffer, room: string, text: string): string {
  const plain = Buffer.from(text, 'utf-8')

  if (plain.length > MAX_VALUE) throw new Error('private message is too large')

  return seal(key, room, plain)
}

export function openMessage(key: Buffer, room: string, packet: unknown): string {
  if (typeof packet !== 'string' || packet.length > MAX_FRAME)
    throw new Error('private packet is not ours')

  const plain = open(key, room, packet)

  if (plain.length > MAX_VALUE) throw new Error('private packet content is not ours')

  return plain.toString('utf-8')
}

/** This computer's vault device, or null when it has none; its private key never leaves main.
 *  Rejects when the key could not be read, which is not the same as having none. */
export async function thisPrivateDevice(): Promise<PrivateDevice | null> {
  const { loadDevice } = await import('../vault/vault.ts')
  const stored = await loadDevice()

  if (!stored?.deviceId || !stored.privateKey) return null
  const privateKey = Buffer.from(stored.privateKey, 'base64')

  if (privateKey.length !== 32) return null

  return { deviceId: stored.deviceId, privateKey, publicKey: publicKeyFromPrivate(privateKey) }
}

export function wrapRoomKey(key: Buffer, room: string, publicKey: string): string {
  const to = Buffer.from(publicKey, 'base64')

  if (to.length !== 32) throw new Error('a device public key is an X25519 key')

  return wrapWithInfo(key, roomWrapInfo(room), EMPTY_AAD, to)
}

export function openRoomKey(wrapped: string, room: string, device: PrivateDevice): Buffer {
  return unwrapWithInfo(wrapped, roomWrapInfo(room), EMPTY_AAD, device.privateKey)
}

/** v3: the roomId rides in the HPKE info; the wrap's AAD is empty. */
const roomWrapInfo = (room: string) => Buffer.from(`nuphos-vault/v1 item-key:${room}`)
const EMPTY_AAD = Buffer.alloc(0)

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

/** What the server announces; an old server (404 or {}) reads as no private rooms. */
export function parsePrivateCapabilities(raw: unknown): PrivateCapabilities {
  return record(raw).privateRooms === true ? { privateRooms: true } : freshNoPrivate()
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

// Creates a room (v2): client-generated roomId (the wrap binds the key to
// it), key wrapped for this device and the confirmed, pinned host device.
export async function createPrivateRoom(
  request: PrivateRequest,
  device: PrivateDevice,
  botSessionId: string,
  host: HostDevice,
): Promise<{ roomId: string; key: Buffer }> {
  const roomId = randomUUID()
  const key = randomBytes(32)
  const mine = { deviceId: device.deviceId, publicKey: device.publicKey.toString('base64') }
  // The Bot on this computer opens the room with this device's own key: one wrap, ours.
  const targets =
    host.deviceId === device.deviceId
      ? [mine]
      : [mine, { deviceId: host.deviceId, publicKey: host.publicKey }]
  const keys = targets.map((target) => ({
    deviceId: target.deviceId,
    wrapped: wrapRoomKey(key, roomId, target.publicKey),
  }))
  const created = record(
    await request('POST', '/mexerica-private/rooms', {
      roomId,
      botSessionId,
      hostVaultDeviceId: host.deviceId,
      keys,
    }),
  )
  const assigned = typeof created.roomId === 'string' ? created.roomId : roomId

  if (assigned !== roomId)
    throw new Error('the server assigned its own roomId; a key wrapped for this room cannot follow')

  return { roomId, key }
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
  senderDeviceId: string,
  kind: PrivateKind,
  text: string,
): Promise<void> {
  await request('POST', `/mexerica-private/rooms/${encodeURIComponent(room)}/packets`, {
    senderDeviceId,
    packet: sealMessage(key, room, text),
    kind,
  })
}
