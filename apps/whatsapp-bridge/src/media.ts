// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { ProtocolError, type IncomingMedia, type MediaType } from './protocol'

export const MEDIA_TYPES: readonly MediaType[] = ['audio', 'video']
/** How long a received media stays reachable for the server's `media.upload`. */
export const MEDIA_TTL_MS = 15 * 60_000
/** Media references kept at once across every account; the oldest goes first. */
export const MEDIA_CACHE_SIZE = 500
/** The most one upload may hold in memory, whatever the server asks. */
export const MAX_UPLOAD_BYTES = 128 * 1024 * 1024
/** Uploads at once across every account, and the memory they may reserve together. */
export const MAX_UPLOADS = 2
export const UPLOAD_MEMORY_BYTES = 256 * 1024 * 1024
/** From the start of the download to the end of the PUT. */
export const UPLOAD_DEADLINE_MS = 5 * 60_000

/**
 * What a received audio or video carries, from the message alone: nothing is downloaded. Voice
 * notes are audio. Anything else, or a malformed field, is not media for the server.
 */
export function mediaOf(content: any): IncomingMedia | undefined {
  const audio = content?.audioMessage
  const video = content?.videoMessage ?? content?.ptvMessage
  const found = audio
    ? { type: 'audio' as const, part: audio }
    : video
      ? { type: 'video' as const, part: video }
      : undefined

  if (!found) return undefined
  const seconds = toNumber(found.part.seconds)
  const bytes = toNumber(found.part.fileLength)
  const mimetype = typeof found.part.mimetype === 'string' ? found.part.mimetype.slice(0, 128) : ''

  return {
    type: found.type,
    seconds: seconds !== undefined && seconds >= 0 ? Math.ceil(seconds) : 0,
    bytes: bytes !== undefined && bytes >= 0 ? bytes : 0,
    mimetype,
  }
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

/**
 * Only what a download needs from a received message: its key and the audio or video part,
 * without caption, quoted message or any other text.
 */
export function downloadableOf(message: any, content: any): unknown {
  const key = message?.key ?? {}
  const part = content?.audioMessage
    ? 'audioMessage'
    : content?.videoMessage
      ? 'videoMessage'
      : content?.ptvMessage
        ? 'ptvMessage'
        : undefined

  if (!part) return undefined
  const { contextInfo: _context, caption: _caption, ...media } = content[part]

  return {
    key: { remoteJid: key.remoteJid, id: key.id, fromMe: key.fromMe, participant: key.participant },
    message: { [part]: media },
  }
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
