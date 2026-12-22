// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { createDecipheriv, createHmac, timingSafeEqual } from 'node:crypto'

import { ProtocolError, type IncomingMedia, type MediaType } from './protocol'

export const MEDIA_TYPES: readonly MediaType[] = ['audio', 'video', 'image', 'document']
/** The longest document name passed on, in characters. */
export const MAX_NAME_LENGTH = 200
/** How long a received media stays reachable for the server's `media.upload`. */
export const MEDIA_TTL_MS = 15 * 60_000
/** Media references kept at once across every account; the oldest goes first. */
export const MEDIA_CACHE_SIZE = 500
/** The most one upload may hold in memory, whatever the server asks. */
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024
/** Uploads at once across every account, and the memory they may reserve together (twice the size each). */
export const MAX_UPLOADS = 2
export const UPLOAD_MEMORY_BYTES = 256 * 1024 * 1024
/** From the start of the download to the end of the PUT. */
export const UPLOAD_DEADLINE_MS = 5 * 60_000

/**
 * What a received audio, video, photo or document carries, from the message alone: nothing is
 * downloaded. Voice notes are audio. A sticker, a view-once media, anything else, or a malformed
 * field is not media for the server; caption, thumbnail and quoted message never leave.
 */
export function mediaOf(content: any): IncomingMedia | undefined {
  const found = mediaPartOf(content)

  // A view-once media is shown once on the phone; it is never kept, whatever its flag reads.
  if (!found || (found.part.viewOnce != null && found.part.viewOnce !== false)) return undefined
  const timed = found.type === 'audio' || found.type === 'video'
  const seconds = timed ? toNumber(found.part.seconds) : 0
  const bytes = toNumber(found.part.fileLength)
  const mimetype = typeof found.part.mimetype === 'string' ? found.part.mimetype.slice(0, 128) : ''
  const name = found.type === 'document' ? documentName(found.part.fileName) : undefined

  return {
    type: found.type,
    seconds: seconds !== undefined && seconds >= 0 ? Math.ceil(seconds) : 0,
    bytes: bytes !== undefined && bytes >= 0 ? bytes : 0,
    mimetype,
    ...(name ? { name } : {}),
  }
}

// Control characters, and the marks that reorder text so a name could read as another.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu

/** A document's name as sent: its last path part, no control characters, at most MAX_NAME_LENGTH. */
export function documentName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const base = value.split(/[/\\]/).at(-1) ?? ''
  const name = Array.from(base.replace(UNSAFE, '').trim()).slice(0, MAX_NAME_LENGTH).join('').trim()

  return name && name !== '.' && name !== '..' ? name : undefined
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (value && typeof (value as { toNumber?: unknown }).toNumber === 'function') {
    const number = (value as { toNumber(): number }).toNumber()

    return Number.isFinite(number) ? number : undefined
  }

  return undefined
}

/** The media types the server allowed for one account; anything else is refused. */
export function mediaTypesOf(value: unknown): Set<MediaType> {
  if (!Array.isArray(value) || value.length > MEDIA_TYPES.length) {
    throw new ProtocolError('bad_request', 'invalid media')
  }
  const types = new Set<MediaType>()

  for (const type of value) {
    if (!MEDIA_TYPES.includes(type as MediaType))
      throw new ProtocolError('bad_request', 'invalid media')
    types.add(type as MediaType)
  }

  return types
}

const PARTS = {
  audioMessage: 'audio',
  videoMessage: 'video',
  ptvMessage: 'video',
  imageMessage: 'image',
  documentMessage: 'document',
} as const
/** The fields WhatsApp needs to fetch and decrypt a media; nothing else is kept. */
const DOWNLOAD_FIELDS = [
  'url',
  'directPath',
  'mediaKey',
  'fileEncSha256',
  'fileSha256',
  'fileLength',
  'mimetype',
] as const

/** The media part of a message and the key family that decrypts it. */
export function mediaPartOf(
  content: any,
): { name: keyof typeof PARTS; type: MediaType; part: any } | undefined {
  for (const name of Object.keys(PARTS) as Array<keyof typeof PARTS>) {
    const part = content?.[name]

    if (part && typeof part === 'object') return { name, type: PARTS[name], part }
  }

  return undefined
}

/**
 * Only what a download needs from a received message: its key and the listed fields of the media
 * part. Caption, thumbnail, quoted message, labels and any other text stay out.
 */
export function downloadableOf(message: any, content: any): unknown {
  const key = message?.key ?? {}
  const found = mediaPartOf(content)

  if (!found) return undefined
  const media: Record<string, unknown> = {}

  for (const field of DOWNLOAD_FIELDS) {
    if (found.part[field] !== undefined && found.part[field] !== null)
      media[field] = found.part[field]
  }

  return {
    key: { remoteJid: key.remoteJid, id: key.id, fromMe: key.fromMe, participant: key.participant },
    message: { [found.name]: media },
  }
}

const MEDIA_HOST = 'mmg.whatsapp.net'

function isWhatsAppHost(url: URL): boolean {
  return (
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    !url.port &&
    (url.hostname === 'whatsapp.net' || url.hostname.endsWith('.whatsapp.net'))
  )
}

/**
 * Where a received media is fetched from: only https on a WhatsApp media host, decided here before
 * any connection opens, whatever the message carries.
 */
export function mediaSourceOf(part: any): URL {
  const refuse = () => new ProtocolError('download_failed', 'media source not allowed')
  let given: URL | undefined

  try {
    given = typeof part?.url === 'string' && part.url ? new URL(part.url) : undefined
  } catch {
    given = undefined
  }
  const directPath = part?.directPath

  if (typeof directPath === 'string' && directPath) {
    if (directPath.length > 4096 || !/^\/[^/\\@\s]/.test(directPath) || /[\\\s]/.test(directPath)) {
      throw refuse()
    }
    const host = given && isWhatsAppHost(given) ? given.hostname : MEDIA_HOST
    let url: URL

    try {
      url = new URL(`https://${host}${directPath}`)
    } catch {
      throw refuse()
    }
    if (url.hostname !== host || !isWhatsAppHost(url)) throw refuse()

    return url
  }
  if (given && isWhatsAppHost(given)) return given
  throw refuse()
}

export type MediaKeys = { iv: Uint8Array; cipherKey: Uint8Array; macKey: Uint8Array }
export type Fetch = (url: string, init: RequestInit) => Promise<Response>

const MAC_LENGTH = 10
const AES_BLOCK = 16

/**
 * Fetches one encrypted WhatsApp media and decrypts it in memory. The GET carries the transfer's
 * signal from the first byte, follows no redirect, stops above \`maxBytes\` and checks the media MAC.
 */
export async function fetchMedia(
  url: URL,
  keys: MediaKeys,
  maxBytes: number,
  signal: AbortSignal,
  get: Fetch = fetch,
): Promise<Uint8Array> {
  const failed = () =>
    signal.aborted
      ? new ProtocolError('cancelled', 'media transfer cancelled')
      : new ProtocolError('download_failed', 'media download failed')
  let response: Response

  try {
    response = await get(url.toString(), {
      method: 'GET',
      headers: { Origin: 'https://web.whatsapp.com' },
      redirect: 'error',
      signal,
    })
  } catch {
    throw failed()
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => undefined)
    if (response.status === 404 || response.status === 410) {
      throw new ProtocolError('media_expired', 'media expired')
    }
    throw failed()
  }
  const reader = response.body.getReader()
  const hmac = createHmac('sha256', keys.macKey).update(keys.iv)
  const decipher = createDecipheriv('aes-256-cbc', keys.cipherKey, keys.iv)
  const chunks: Buffer[] = []
  let fetched = 0
  let total = 0
  let tail = Buffer.alloc(0)
  const keep = (data: Buffer) => {
    total += data.length
    if (total > maxBytes) throw new ProtocolError('media_too_large', 'media too large')
    if (data.length) chunks.push(data)
  }

  try {
    for (;;) {
      let read: Awaited<ReturnType<typeof reader.read>>

      try {
        read = await reader.read()
      } catch {
        throw failed()
      }
      if (read.done) break
      fetched += read.value.length
      if (fetched > maxBytes + AES_BLOCK + MAC_LENGTH) {
        throw new ProtocolError('media_too_large', 'media too large')
      }
      const data = Buffer.concat([tail, read.value])
      const cut = data.length - MAC_LENGTH

      if (cut <= 0) {
        tail = data
        continue
      }
      tail = Buffer.from(data.subarray(cut))
      hmac.update(data.subarray(0, cut))
      keep(decipher.update(data.subarray(0, cut)))
    }
    if (signal.aborted) throw failed()
    const mac = hmac.digest().subarray(0, MAC_LENGTH)

    if (tail.length !== MAC_LENGTH || !timingSafeEqual(mac, tail)) throw failed()
    try {
      keep(decipher.final())
    } catch {
      throw failed()
    }
  } catch (error) {
    chunks.length = 0
    await reader.cancel().catch(() => undefined)
    throw error
  }
  const bytes = Buffer.concat(chunks, total)

  chunks.length = 0

  return bytes
}

type Entry = {
  account: string
  chat: string
  generation: number
  message: unknown
  media: IncomingMedia
  at: number
}

/**
 * Received media the server may still ask for, in memory only and for a short time. Only media of
 * a type the server allowed for that account enters; nothing is downloaded until it asks.
 */
export class MediaCache {
  private readonly entries = new Map<string, Entry>()
  private timer?: ReturnType<typeof setTimeout>

  constructor(
    private readonly now: () => number = Date.now,
    private readonly size = MEDIA_CACHE_SIZE,
    private readonly ttlMs = MEDIA_TTL_MS,
  ) {}

  put(entry: Omit<Entry, 'at'> & { id: string }): void {
    const { id, ...rest } = entry
    const key = `${rest.account}\n${rest.chat}\n${id}`

    this.entries.delete(key)
    this.entries.set(key, { ...rest, at: this.now() })
    while (this.entries.size > this.size) {
      const oldest = this.entries.keys().next().value

      if (oldest === undefined) break
      this.entries.delete(oldest)
    }
    this.schedule()
  }

  /** Takes the media out: one upload per message. */
  take(account: string, chat: string, id: string): Entry | undefined {
    const key = `${account}\n${chat}\n${id}`
    const entry = this.entries.get(key)

    this.entries.delete(key)
    this.schedule()
    if (!entry || this.now() - entry.at > this.ttlMs) return undefined

    return entry
  }

  /** Forgets every media of an account, when it stops or its types change. */
  forget(account: string, keep: (media: IncomingMedia) => boolean = () => false): void {
    for (const [key, entry] of this.entries) {
      if (entry.account === account && !keep(entry.media)) this.entries.delete(key)
    }
    this.schedule()
  }

  /** Drops what expired; entries are in arrival order, so the oldest come first. */
  sweep(): void {
    const now = this.now()

    for (const [key, entry] of this.entries) {
      if (now - entry.at <= this.ttlMs) break
      this.entries.delete(key)
    }
  }

  /** Expired media go away on time, even when no message or request arrives after them. */
  private schedule(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
    const first = this.entries.values().next().value

    if (!first) return
    const delay = Math.max(first.at + this.ttlMs - this.now(), 0) + 1

    this.timer = setTimeout(() => {
      this.timer = undefined
      this.sweep()
      this.schedule()
    }, delay)
    this.timer.unref?.()
  }

  close(): void {
    this.entries.clear()
    this.schedule()
  }

  count(): number {
    return this.entries.size
  }
}

/** Where a download goes: a one-time signed https address the server obtained from its provider. */
export function uploadUrlOf(value: unknown): URL {
  if (typeof value !== 'string' || value.length > 4096) {
    throw new ProtocolError('bad_request', 'invalid upload url')
  }
  let url: URL

  try {
    url = new URL(value)
  } catch {
    throw new ProtocolError('bad_request', 'invalid upload url')
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new ProtocolError('bad_request', 'invalid upload url')
  }

  return url
}

/** Downloads the bot's own file from its one-time address: exactly `size` bytes, or nothing. */
export async function getFile(
  url: URL,
  size: number,
  signal: AbortSignal,
  get: Fetch = fetch,
): Promise<Uint8Array> {
  const failed = () => new ProtocolError('download_failed', 'file download failed')
  const bytes = new Uint8Array(size)
  let read = 0

  try {
    const response = await get(url.toString(), { method: 'GET', redirect: 'error', signal })

    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => undefined)
      throw failed()
    }
    // Leaving the loop early cancels the body.
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      if (read + chunk.length > size) throw failed()
      bytes.set(chunk, read)
      read += chunk.length
    }
  } catch {
    throw failed()
  }
  if (read !== size) throw failed()

  return bytes
}

/** What WhatsApp is given to send one file; an Ogg audio goes as a voice message. */
export function fileContent(
  type: MediaType,
  bytes: Uint8Array,
  file: { mimetype: string; name: string; caption?: string },
): Record<string, unknown> {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const said = file.caption ? { caption: file.caption } : {}

  if (type === 'audio') {
    return file.mimetype.startsWith('audio/ogg')
      ? { audio: data, mimetype: 'audio/ogg; codecs=opus', ptt: true }
      : { audio: data, mimetype: file.mimetype }
  }
  if (type === 'document') {
    return { document: data, mimetype: file.mimetype, fileName: file.name, ...said }
  }

  return { [type]: data, mimetype: file.mimetype, ...said }
}

export type Put = (url: string, init: RequestInit) => Promise<Response>

/**
 * Sends the decrypted bytes to the signed address with one PUT, from memory; they are never
 * written to disk and the address is never logged.
 */
export async function putMedia(
  url: URL,
  bytes: Uint8Array,
  mimetype: string,
  put: Put = fetch,
  signal: AbortSignal = AbortSignal.timeout(UPLOAD_DEADLINE_MS),
): Promise<void> {
  let status: number

  try {
    const response = await put(url.toString(), {
      method: 'PUT',
      body: bytes,
      headers: { 'Content-Type': mimetype || 'application/octet-stream' },
      redirect: 'error',
      signal,
    })

    status = response.status
    await response.body?.cancel().catch(() => undefined)
  } catch {
    throw new ProtocolError('upload_failed', 'upload failed')
  }
  if (status < 200 || status >= 300) throw new ProtocolError('upload_failed', 'upload refused')
}
