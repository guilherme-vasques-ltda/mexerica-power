// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

/**
 * The wire between the bridge and the Mexerica server: one JSON object per line over a local
 * stream socket. The server opens the connection and must send `hello` with the shared token
 * first. Requests flow both ways; the bridge asks the server for the session keys it needs and
 * never keeps them on disk.
 */
/** 2: sockets, `stop`, `logout` and `auth.*` are bound to one pairing attempt (`generation`). */
export const PROTOCOL_VERSION = 2
export const MAX_FRAME_BYTES = 16 * 1024 * 1024
export const MAX_TEXT_LENGTH = 4096
export const MAX_AUTH_KEYS_PER_CALL = 64
/** One session value; 64 of them stay well under one frame. */
export const MAX_AUTH_VALUE_BYTES = 192 * 1024
const NEWLINE = 0x0a

export type Request = { t: 'req'; id: number; m: string; p?: unknown }
export type Response =
  | { t: 'res'; id: number; ok: true; r?: unknown }
  | { t: 'res'; id: number; ok: false; e: { code: string; message: string } }
export type Event = { t: 'evt'; e: string; p: unknown }
export type Frame = Request | Response | Event

export type AccountState = 'connecting' | 'open' | 'closed' | 'logged-out'

export type MediaType = 'audio' | 'video' | 'image' | 'document'

/** What a received media declares; the bytes stay on WhatsApp until the server asks. */
export type IncomingMedia = {
  type: MediaType
  seconds: number
  bytes: number
  mimetype: string
  /** Only on a document: its file name, cleaned, when it has one. */
  name?: string
}

/**
 * What this bridge can do beyond protocol 2, announced in the \`hello\` answer. \`media.files\`: it
 * takes \`image\` and \`document\` among the media types, so an older bridge is never sent them.
 * \`contact.picture\`: it answers a chat's small profile picture, as bytes.
 */
export const FEATURES = [
  'media.revision',
  'media.staged',
  'media.files',
  'message.history',
  'contact.picture',
] as const

/**
 * What the bridge on the bot's own computer answers to `host.features`; one older than the method
 * refuses it as unknown. `inbox.transcript`: it keeps a message's transcript beside the message.
 * `message.fileStaged`: it downloads a file of the bot, and sends it to a chat only when told to.
 * `inbox.forget`: it deletes a chat, or what is older than a time, from what it keeps.
 */
export const HOST_FEATURES = [
  ...FEATURES,
  'inbox.transcript',
  'message.fileStaged',
  'inbox.forget',
] as const

export type IncomingMessage = {
  account: string
  /** The pairing attempt whose socket heard it. */
  generation?: number
  id: string
  chat: string
  sender: string
  fromMe: boolean
  group: boolean
  pushName?: string
  kind: 'text' | 'other'
  text?: string
  /** Only on a media; \`kind\` stays \`other\` so an older server reads it as before. */
  media?: IncomingMedia
  timestamp: number
}

const ACCOUNT_ID = /^[A-Za-z0-9_-]{1,64}$/
const JID = /^[0-9A-Za-z.:_-]{1,96}@(s\.whatsapp\.net|g\.us|lid)$/

export function isAccountId(value: unknown): value is string {
  return typeof value === 'string' && ACCOUNT_ID.test(value)
}

export function isJid(value: unknown): value is string {
  return typeof value === 'string' && JID.test(value)
}

export class ProtocolError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

export function encodeFrame(frame: Frame): string {
  return `${JSON.stringify(frame)}\n`
}

function isFrame(value: unknown): value is Frame {
  if (!value || typeof value !== 'object') return false
  const frame = value as Record<string, unknown>

  if (frame.t === 'req') return Number.isSafeInteger(frame.id) && typeof frame.m === 'string'
  if (frame.t === 'res') return Number.isSafeInteger(frame.id) && typeof frame.ok === 'boolean'
  if (frame.t === 'evt') return typeof frame.e === 'string'

  return false
}

/** Splits a byte stream into frames; a line over the byte limit or not a frame is fatal. */
export class FrameReader {
  private buffer = new Uint8Array(0)
  private readonly decoder = new TextDecoder()

  push(chunk: Uint8Array): Frame[] {
    const joined = new Uint8Array(this.buffer.length + chunk.length)

    joined.set(this.buffer)
    joined.set(chunk, this.buffer.length)
    const frames: Frame[] = []
    let start = 0
    let newline = joined.indexOf(NEWLINE, start)

    while (newline !== -1) {
      if (newline - start > MAX_FRAME_BYTES) {
        throw new ProtocolError('frame_too_large', 'frame exceeds the size limit')
      }
      const line = this.decoder.decode(joined.subarray(start, newline))

      if (line.trim()) frames.push(parseFrame(line))
      start = newline + 1
      newline = joined.indexOf(NEWLINE, start)
    }
    this.buffer = joined.slice(start)
    if (this.buffer.length > MAX_FRAME_BYTES) {
      throw new ProtocolError('frame_too_large', 'frame exceeds the size limit')
    }

    return frames
  }
}

/** The byte length a frame takes on the wire. */
export function frameBytes(frame: Frame): number {
  return Buffer.byteLength(encodeFrame(frame))
}

function parseFrame(line: string): Frame {
  let value: unknown

  try {
    value = JSON.parse(line)
  } catch {
    throw new ProtocolError('bad_frame', 'frame is not JSON')
  }
  if (!isFrame(value)) throw new ProtocolError('bad_frame', 'frame has an unknown shape')

  return value
}
