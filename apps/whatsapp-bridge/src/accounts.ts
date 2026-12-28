// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).
import { randomUUID } from 'node:crypto'

import {
  isAccountId,
  isJid,
  MAX_TEXT_LENGTH,
  ProtocolError,
  type AccountState,
  type IncomingMessage,
} from './protocol'
import {
  documentName,
  downloadableOf,
  fileContent,
  getFile,
  MAX_UPLOAD_BYTES,
  MAX_UPLOADS,
  MEDIA_TYPES,
  MediaCache,
  mediaOf,
  mediaTypesOf,
  putMedia,
  UPLOAD_DEADLINE_MS,
  UPLOAD_MEMORY_BYTES,
  uploadUrlOf,
  type Put,
} from './media'
import { dropReason, Tally } from './tally'
import type { MediaType } from './protocol'
import type { SessionKeys } from './session'

/** The part of a WhatsApp Web socket the bridge drives; the real one comes from `whatsapp.ts`. */
export type SocketLike = {
  ev: { on(event: string, listener: (payload: any) => void): void }
  requestPairingCode(phone: string): Promise<string>
  logout(): Promise<void>
  end(error: Error | undefined): void | Promise<void>
  sendMessage(
    jid: string,
    content: { text: string } | Record<string, unknown>,
    options?: { quoted?: unknown },
  ): Promise<any>
  /** Downloads and decrypts a received media in memory, refusing more than \`maxBytes\`. */
  downloadMedia?(message: unknown, maxBytes: number, signal: AbortSignal): Promise<Uint8Array>
  /** A chat's small profile picture; null when it has none or its privacy hides it. */
  profilePicture?(jid: string, signal: AbortSignal): Promise<Uint8Array | null>
  user?: { id?: string }
}

export type Connect = (account: string, keys: SessionKeys) => Promise<SocketLike>

export type Emit = (event: string, payload: unknown) => void

/** The longest a server keeps a message (its widest retention); older history stays behind. */
export const HISTORY_DAYS = 90

const LOGGED_OUT = 401
const REPLACED = 440
const RESTART_REQUIRED = 515
const MAX_BACKOFF_MS = 60_000
const PAIRING_READY_MS = 20_000
const PICTURE_TIMEOUT_MS = 15_000

type Upload = {
  account: Account
  /** Of a received media; a file the bot sends has none, and no choice of types stops it. */
  type?: MediaType
  bytes: number
  controller: AbortController
}

type Held = {
  upload: Upload
  bytes: Uint8Array
  mimetype: string
  generation: number
  signal: AbortSignal
  timer: ReturnType<typeof setTimeout>
  /** Only on a file the bot sends: how WhatsApp shows it. */
  file?: { type: MediaType; name: string }
}

/** How long a downloaded media or file waits for the server to send or drop it. */
const HOLD_MS = 60_000

type Account = {
  id: string
  /** The server's attempt this socket belongs to; events carry it so late ones can be ignored. */
  generation: number
  socket?: SocketLike
  state: AccountState
  stopped: boolean
  attempts: number
  timer?: ReturnType<typeof setTimeout>
  awaitingQr: Array<() => void>
  qrReady: boolean
  registered: boolean
}

function generationOf(value: unknown): number {
  if (value === undefined) return 0
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new ProtocolError('bad_request', 'invalid generation')
  }

  return value
}

function statusCode(update: any): number | undefined {
  const code = update?.lastDisconnect?.error?.output?.statusCode

  return typeof code === 'number' ? code : undefined
}

/** When WhatsApp says the message was sent, in seconds; undefined when it does not say. */
function sentSeconds(value: unknown): number | undefined {
  const seconds =
    value && typeof (value as { toNumber?: unknown }).toNumber === 'function'
      ? (value as { toNumber(): number }).toNumber()
      : value

  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
    ? seconds
    : undefined
}

function toSeconds(value: unknown): number {
  return sentSeconds(value) ?? Math.floor(Date.now() / 1000)
}

const VIEW_ONCE = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension'] as const
const ENVELOPES = ['ephemeralMessage', ...VIEW_ONCE, 'documentWithCaptionMessage', 'editedMessage']
const MAX_ENVELOPES = 4

/**
 * The message inside its envelopes, and whether it is private: any view-once envelope on the way,
 * or envelopes nested deeper than read. A private message never carries media to the server.
 */
function unwrap(message: any): { content: any; viewOnce: boolean } {
  let content = message
  let viewOnce = false

  for (let depth = 0; content; depth++) {
    const name = ENVELOPES.find((envelope) => content[envelope] != null)

    if (VIEW_ONCE.some((envelope) => content[envelope] != null)) viewOnce = true
    if (!name) break
    if (depth === MAX_ENVELOPES) return { content, viewOnce: true }
    const inner = content[name]?.message

    if (!inner) break
    content = inner
  }

  return { content, viewOnce }
}

/** Maps a WhatsApp Web message to what the server needs; status updates are dropped. */
export function toIncoming(account: string, message: any): IncomingMessage | undefined {
  const key = message?.key
  const chat = key?.remoteJid

  if (typeof chat !== 'string' || typeof key?.id !== 'string') return undefined
  if (chat === 'status@broadcast' || chat.endsWith('@broadcast') || chat.endsWith('@newsletter')) {
    return undefined
  }
  const { content, viewOnce } = unwrap(message.message)

  if (!content || content.protocolMessage || content.reactionMessage) return undefined
  const text: unknown = content.conversation ?? content.extendedTextMessage?.text
  const media = viewOnce ? undefined : mediaOf(content)
  const group = chat.endsWith('@g.us')
  const sender = group ? key.participant : chat

  return {
    account,
    id: key.id,
    chat,
    sender: typeof sender === 'string' ? sender : chat,
    fromMe: key.fromMe === true,
    group,
    ...(typeof message.pushName === 'string' ? { pushName: message.pushName } : {}),
    ...(typeof text === 'string' ? { kind: 'text' as const, text } : { kind: 'other' as const }),
    ...(media ? { media } : {}),
    timestamp: toSeconds(message.messageTimestamp),
  }
}

/** Every WhatsApp number the server asked the bridge to hold, one socket each. */
export class Accounts {
  private readonly accounts = new Map<string, Account>()
  /** The last generation the server stopped or unlinked; an older or equal start is refused. */
  private readonly fences = new Map<string, number>()
  /** Unlinked numbers (by generation) whose session the server has not yet confirmed deleted. */
  private readonly pendingClear = new Map<string, number>()
  /** Start, stop and logout of one number run one at a time, in the order they arrived. */
  private readonly queues = new Map<string, Promise<unknown>>()
  /** The media types the server lets each running number keep; none by default. */
  private readonly mediaTypes = new Map<string, Set<MediaType>>()
  /** The newest choice each number's attempt applied; kept while the number is stopped. */
  private readonly mediaRevs = new Map<
    string,
    { generation: number; rev: number; types: Set<MediaType> }
  >()
  /** Media downloaded and waiting for the server's `media.put`, by one-time token. */
  private readonly held = new Map<string, Held>()
  /** Downloads and PUTs in flight; revoking a type or stopping the number cancels them. */
  private readonly uploads = new Set<Upload>()
  /** What the sockets heard, said now and then by the process (`index.ts`). */
  readonly tally = new Tally()

  constructor(
    private readonly connect: Connect,
    private readonly keysFor: (account: string, generation: number) => SessionKeys,
    private readonly emit: Emit,
    private readonly mediaCache = new MediaCache(),
    private readonly put: Put = fetch,
  ) {}

  private serial<T>(id: string, run: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(id) ?? Promise.resolve()
    const next = previous.catch(() => undefined).then(run)
    const settled = next.catch(() => undefined)

    this.queues.set(id, settled)
    void settled.then(() => {
      if (this.queues.get(id) === settled) this.queues.delete(id)
    })

    return next
  }

  async start(id: unknown, generation?: unknown): Promise<{ state: AccountState }> {
    if (!isAccountId(id)) throw new ProtocolError('bad_request', 'invalid account')
    const gen = generationOf(generation)

    return this.serial(id, () => this.startNow(id, gen))
  }

  private async startNow(id: string, gen: number): Promise<{ state: AccountState }> {
    if (gen <= (this.fences.get(id) ?? -1)) {
      throw new ProtocolError('stale', 'this attempt was already stopped')
    }
    const existing = this.accounts.get(id)

    if (existing && !existing.stopped) {
      if (existing.generation >= gen) return { state: existing.state }
      this.halt(existing)
      this.accounts.delete(id)
      await existing.socket?.end(undefined)
    }
    const account: Account = {
      id,
      generation: gen,
      state: 'connecting',
      stopped: false,
      attempts: 0,
      awaitingQr: [],
      qrReady: false,
      registered: false,
    }

    this.accounts.set(id, account)
    try {
      const pending = this.pendingClear.get(id)

      if (pending !== undefined) {
        await this.keysFor(id, pending).clear()
        this.pendingClear.delete(id)
      }
      await this.open(account)
    } catch (error) {
      this.halt(account)
      if (this.accounts.get(id) === account) this.accounts.delete(id)
      throw error
    }

    return { state: account.state }
  }

  /**
   * A chat's profile picture as base64, or null when it has none, its privacy hides it or it
   * cannot be fetched now. Only the bytes leave the bridge, never WhatsApp's address for them.
   */
  async picture(
    id: unknown,
    generation: unknown,
    chat: unknown,
  ): Promise<{ image: string | null }> {
    const account = this.running(id, generation)

    if (!isJid(chat)) throw new ProtocolError('bad_request', 'invalid chat')
    const socket = account.socket

    if (account.state !== 'open' || !socket?.profilePicture) {
      throw new ProtocolError('not_connected', 'account is not connected')
    }
    const bytes = await socket
      .profilePicture(chat, AbortSignal.timeout(PICTURE_TIMEOUT_MS))
      .catch(() => null)

    return { image: bytes ? Buffer.from(bytes).toString('base64') : null }
  }

  async pairingCode(id: unknown, phone: unknown, generation?: unknown): Promise<{ code: string }> {
    const account = this.running(id, generation)

    if (typeof phone !== 'string' || !/^\d{8,15}$/.test(phone)) {
      throw new ProtocolError('bad_request', 'invalid phone number')
    }
    if (account.registered) throw new ProtocolError('already_paired', 'account is already paired')
    await this.waitForQr(account)
    const socket = account.socket

    if (!socket || account.stopped || this.accounts.get(account.id) !== account) {
      throw new ProtocolError('not_connected', 'account is not connected')
    }

    return { code: await socket.requestPairingCode(phone) }
  }

  /** Stops the socket of this generation or an older one; a newer socket is left alone. */
  async stop(id: unknown, generation?: unknown): Promise<void> {
    if (!isAccountId(id)) throw new ProtocolError('bad_request', 'invalid account')
    const gen = generation === undefined ? undefined : generationOf(generation)

    return this.serial(id, async () => {
      if (gen !== undefined) this.fence(id, gen)
      const account = this.accounts.get(id)

      if (!account || (gen !== undefined && account.generation > gen)) return
      this.halt(account)
      this.accounts.delete(id)
      await account.socket?.end(undefined)
    })
  }

  /**
   * Unlinks the device from the phone, then forgets the session on the server. Only an open
   * connection can ask WhatsApp to unlink; otherwise the session stays and the caller may retry.
   * Once unlinked, the session is forgotten the same way as a revoked one: retried until the
   * server confirms, and a start of the same number waits for it. `cleared` says whether the
   * server already confirmed; when it did not, the server must delete the session itself.
   */
  async logout(id: unknown, generation?: unknown): Promise<{ cleared: boolean }> {
    if (!isAccountId(id)) throw new ProtocolError('bad_request', 'invalid account')

    return this.serial(id, () => this.logoutNow(id, generation))
  }

  private async logoutNow(id: string, generation: unknown): Promise<{ cleared: boolean }> {
    const account = this.running(id, generation)
    const socket = account.socket

    if (account.state !== 'open' || !socket) {
      throw new ProtocolError('not_connected', 'account is not connected')
    }
    if (generation !== undefined) this.fence(account.id, account.generation)
    await socket.logout()
    this.halt(account)
    this.accounts.delete(account.id)
    account.socket = undefined
    this.pendingClear.set(account.id, account.generation)
    await socket.end(undefined)
    const cleared = await this.clearRevoked(account.id)

    this.setState(account, 'logged-out')

    return { cleared }
  }

  /**
   * `message.send` bound to one pairing attempt: refused without the generation it was meant for,
   * so a reply never leaves by a number paired after it was written.
   */
  async reply(params: unknown): Promise<{ id: string }> {
    if (typeof (params as { generation?: unknown } | null)?.generation !== 'number') {
      throw new ProtocolError('bad_request', 'generation required')
    }

    return this.send(params)
  }

  async send(params: unknown): Promise<{ id: string }> {
    const { account: id, to, text, quote, generation } = (params ?? {}) as Record<string, unknown>
    const account = this.running(id)

    if (generation !== undefined && generation !== account.generation) {
      throw new ProtocolError('stale_generation', 'another pairing attempt')
    }

    if (!isJid(to)) throw new ProtocolError('bad_request', 'invalid recipient')
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT_LENGTH) {
      throw new ProtocolError('bad_request', 'invalid text')
    }
    if (account.state !== 'open' || !account.socket) {
      throw new ProtocolError('not_connected', 'account is not connected')
    }
    const quoted = quoteOf(to, quote)
    const sent = await account.socket.sendMessage(to, { text }, quoted ? { quoted } : undefined)
    const sentId = sent?.key?.id

    if (typeof sentId !== 'string') throw new ProtocolError('send_unconfirmed', 'no message id')

    return { id: sentId }
  }

  /**
   * Downloads one of the bot's files from the one-time https address the server gives and holds it
   * for a short while under a one-time token. Nothing leaves yet: the server checks again that its
   * owner still wants it sent, then calls `sendFile`, or `dropMedia`.
   */
  async fetchFile(params: unknown): Promise<{ token: string; bytes: number }> {
    const p = (params ?? {}) as Record<string, unknown>
    const { type, mimetype, bytes, generation } = p

    if (typeof generation !== 'number')
      throw new ProtocolError('bad_request', 'generation required')
    const account = this.running(p.account, generation)
    const kind = MEDIA_TYPES.find((known) => known === type)
    const name = documentName(p.name)

    if (
      !kind ||
      !name ||
      typeof mimetype !== 'string' ||
      !/^[\w.+-]+\/[\w.+-]+$/.test(mimetype) ||
      mimetype.length > 128 ||
      typeof bytes !== 'number' ||
      !Number.isSafeInteger(bytes) ||
      bytes < 1 ||
      bytes > MAX_UPLOAD_BYTES
    ) {
      throw new ProtocolError('bad_request', 'invalid file')
    }
    const url = uploadUrlOf(p.url)

    if (account.state !== 'open') throw new ProtocolError('not_connected', 'not connected')
    this.roomFor(bytes)
    const upload: Upload = { account, bytes: bytes * 2, controller: new AbortController() }
    const signal = AbortSignal.any([
      upload.controller.signal,
      AbortSignal.timeout(UPLOAD_DEADLINE_MS),
    ])

    this.uploads.add(upload)
    try {
      const data = await getFile(url, bytes, signal, this.put)

      if (signal.aborted) throw new ProtocolError('cancelled', 'file transfer cancelled')

      return this.hold({
        upload,
        bytes: data,
        mimetype,
        generation,
        signal,
        file: { type: kind, name },
      })
    } catch (error) {
      this.uploads.delete(upload)
      throw error
    }
  }

  /**
   * Sends a file `fetchFile` holds to a chat, once, bound to one pairing attempt like `reply`. A
   * number stopped meanwhile sends nothing. WhatsApp that never answers, or a number stopped while
   * it is asked, frees the place; then it is not known whether the file went.
   */
  async sendFile(params: unknown): Promise<{ id: string }> {
    const p = (params ?? {}) as Record<string, unknown>
    const { to, token, caption, generation } = p

    if (typeof generation !== 'number')
      throw new ProtocolError('bad_request', 'generation required')
    const account = this.running(p.account, generation)
    const held = typeof token === 'string' ? this.held.get(token) : undefined

    if (!held?.file || held.upload.account !== account) {
      throw new ProtocolError('media_gone', 'file is no longer held')
    }
    this.held.delete(token as string)
    clearTimeout(held.timer)
    // One try per token: a bad request also frees what was held.
    try {
      if (!isJid(to)) throw new ProtocolError('bad_request', 'invalid recipient')
      if (
        caption !== undefined &&
        (typeof caption !== 'string' ||
          caption.length > MAX_TEXT_LENGTH ||
          held.file.type === 'audio')
      ) {
        throw new ProtocolError('bad_request', 'invalid caption')
      }
      const quoted = quoteOf(to, p.quote)

      if (account.state !== 'open' || !account.socket)
        throw new ProtocolError('not_connected', 'account is not connected')
      const content = fileContent(held.file.type, held.bytes, {
        mimetype: held.mimetype,
        name: held.file.name,
        caption,
      })
      const signal = AbortSignal.any([
        held.upload.controller.signal,
        AbortSignal.timeout(UPLOAD_DEADLINE_MS),
      ])
      const givenUp = new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () =>
          reject(new ProtocolError('send_unconfirmed', 'no answer from WhatsApp')),
        )
      })
      const sent = await Promise.race([
        account.socket.sendMessage(to, content, quoted ? { quoted } : undefined),
        givenUp,
      ])
      const id = sent?.key?.id

      if (typeof id !== 'string') throw new ProtocolError('send_unconfirmed', 'no message id')

      return { id }
    } finally {
      this.uploads.delete(held.upload)
    }
  }

  /**
   * Which received media of this number the server may later ask for. Until it says so, and after
   * the number stops, no media reference is kept and nothing can be downloaded. Every choice carries
   * its revision: an older one changes nothing and a different list under the same one is refused,
   * so servers answering out of order cannot bring back a kind turned off. The answer says which
   * revision holds.
   */
  media(
    id: unknown,
    generation: unknown,
    types: unknown,
    rev?: unknown,
  ): { types: MediaType[]; rev: number } {
    if (typeof generation !== 'number')
      throw new ProtocolError('bad_request', 'generation required')
    if (rev === undefined) throw new ProtocolError('bad_request', 'revision required')
    if (typeof rev !== 'number' || !Number.isSafeInteger(rev) || rev < 0)
      throw new ProtocolError('bad_request', 'invalid revision')
    const account = this.running(id, generation)
    const last = this.mediaRevs.get(account.id)

    if (last?.generation === generation && rev < last.rev)
      return { types: [...(this.mediaTypes.get(account.id) ?? [])], rev: last.rev }
    const allowed = mediaTypesOf(types)

    if (
      last?.generation === generation &&
      rev === last.rev &&
      (allowed.size !== last.types.size || [...allowed].some((type) => !last.types.has(type)))
    ) {
      throw new ProtocolError('stale', 'this revision already holds another list')
    }
    this.mediaRevs.set(account.id, { generation, rev, types: allowed })

    if (allowed.size) this.mediaTypes.set(account.id, allowed)
    else this.mediaTypes.delete(account.id)
    this.mediaCache.forget(account.id, (media) => allowed.has(media.type))
    this.cancelUploads(account, (upload) => Boolean(upload.type && !allowed.has(upload.type)))

    return { types: [...allowed], rev }
  }

  /**
   * Downloads one received media into memory and holds it for a short while under a
   * one-time token. Nothing leaves yet: the server checks again that its owner still wants it sent,
   * then calls `media.put`, or `media.drop`.
   */
  async fetchMedia(params: unknown): Promise<{ token: string; bytes: number }> {
    const {
      account: id,
      generation,
      chat,
      id: messageId,
      maxBytes,
    } = (params ?? {}) as Record<string, unknown>
    if (typeof generation !== 'number')
      throw new ProtocolError('bad_request', 'generation required')
    const account = this.running(id, generation)

    if (typeof messageId !== 'string' || !/^[0-9A-Za-z_-]{1,128}$/.test(messageId)) {
      throw new ProtocolError('bad_request', 'invalid message id')
    }
    if (!isJid(chat)) throw new ProtocolError('bad_request', 'invalid chat')
    if (
      typeof maxBytes !== 'number' ||
      !Number.isSafeInteger(maxBytes) ||
      maxBytes < 1 ||
      maxBytes > MAX_UPLOAD_BYTES
    ) {
      throw new ProtocolError('bad_request', 'invalid size limit')
    }
    this.roomFor(maxBytes)
    const socket = account.socket

    // Checked before the media is taken, so a number that is reconnecting keeps it for a retry.
    if (account.state !== 'open' || !socket?.downloadMedia) {
      throw new ProtocolError('not_connected', 'account is not connected')
    }
    const entry = this.mediaCache.take(account.id, chat, messageId)

    if (!entry || entry.generation !== account.generation) {
      throw new ProtocolError('media_gone', 'media is no longer available')
    }
    if (!this.mediaTypes.get(account.id)?.has(entry.media.type)) {
      throw new ProtocolError('media_not_allowed', 'media type is not allowed')
    }
    if (entry.media.bytes > maxBytes) throw new ProtocolError('media_too_large', 'media too large')
    const upload: Upload = {
      account,
      type: entry.media.type,
      bytes: maxBytes * 2,
      controller: new AbortController(),
    }
    const signal = AbortSignal.any([
      upload.controller.signal,
      AbortSignal.timeout(UPLOAD_DEADLINE_MS),
    ])

    this.uploads.add(upload)
    try {
      let bytes: Uint8Array

      try {
        bytes = await socket.downloadMedia(entry.message, maxBytes, signal)
      } catch (error) {
        this.stillAllowed(upload, entry.generation, signal)
        if (error instanceof ProtocolError) throw error
        throw new ProtocolError('download_failed', 'media download failed')
      }
      this.stillAllowed(upload, entry.generation, signal)

      return this.hold({
        upload,
        bytes,
        mimetype: entry.media.mimetype,
        generation: entry.generation,
        signal,
      })
    } catch (error) {
      this.uploads.delete(upload)
      throw error
    }
  }

  /** PUTs a held media, once, to the one-time address the server got from its provider. */
  async sendMedia(params: unknown): Promise<{ bytes: number }> {
    const { account: id, generation, token, uploadUrl } = (params ?? {}) as Record<string, unknown>

    if (typeof generation !== 'number')
      throw new ProtocolError('bad_request', 'generation required')
    const account = this.running(id, generation)
    const held = typeof token === 'string' ? this.held.get(token) : undefined

    if (!held || held.upload.account !== account) {
      throw new ProtocolError('media_gone', 'media is no longer available')
    }
    this.held.delete(token as string)
    clearTimeout(held.timer)
    // One try per token: a bad address also frees what was held.
    try {
      const url = uploadUrlOf(uploadUrl)

      this.stillAllowed(held.upload, held.generation, held.signal)
      await putMedia(url, held.bytes, held.mimetype, this.put, held.signal)
      this.stillAllowed(held.upload, held.generation, held.signal)

      return { bytes: held.bytes.length }
    } finally {
      this.uploads.delete(held.upload)
    }
  }

  /** Forgets a held media without sending it. */
  dropMedia(params: unknown): Record<string, never> {
    const { account: id, generation, token } = (params ?? {}) as Record<string, unknown>

    if (typeof generation !== 'number')
      throw new ProtocolError('bad_request', 'generation required')
    const account = this.running(id, generation)
    const held = typeof token === 'string' ? this.held.get(token) : undefined

    if (held?.upload.account === account) this.release(token as string)

    return {}
  }

  /** Keeps downloaded bytes for HOLD_MS under a new one-time token. */
  private hold(held: Omit<Held, 'timer'>): { token: string; bytes: number } {
    const token = randomUUID()
    const timer = setTimeout(() => this.release(token), HOLD_MS)

    timer.unref?.()
    this.held.set(token, { ...held, timer })

    return { token, bytes: held.bytes.length }
  }

  private release(token: string): void {
    const held = this.held.get(token)

    if (!held) return
    clearTimeout(held.timer)
    this.held.delete(token)
    this.uploads.delete(held.upload)
  }

  /** Refuses a transfer past how many may run, or the memory they may take, together. */
  private roomFor(bytes: number): void {
    let reserved = 0

    for (const upload of this.uploads) reserved += upload.bytes
    if (this.uploads.size >= MAX_UPLOADS || reserved + bytes * 2 > UPLOAD_MEMORY_BYTES) {
      throw new ProtocolError('busy', 'too many media transfers')
    }
  }

  /** Right before and after the PUT: the number, its attempt and its permission still hold. */
  private stillAllowed(upload: Upload, generation: number, signal: AbortSignal): void {
    const { account } = upload

    if (
      upload.controller.signal.aborted ||
      account.stopped ||
      this.accounts.get(account.id) !== account ||
      account.generation !== generation ||
      !upload.type ||
      !this.mediaTypes.get(account.id)?.has(upload.type)
    ) {
      throw new ProtocolError('cancelled', 'media transfer cancelled')
    }
    if (signal.aborted) throw new ProtocolError('timeout', 'media transfer took too long')
  }

  private cancelUploads(account: Account, which: (upload: Upload) => boolean = () => true): void {
    for (const upload of this.uploads) {
      if (upload.account === account && which(upload)) upload.controller.abort()
    }
    for (const [token, held] of this.held) {
      if (held.upload.controller.signal.aborted) this.release(token)
    }
  }

  /** The generation a number is currently held under, if it is held at all. */
  attempt(id: string): number | undefined {
    return this.accounts.get(id)?.generation
  }

  list(): Array<{ account: string; state: AccountState }> {
    return [...this.accounts.values()].map((account) => ({
      account: account.id,
      state: account.state,
    }))
  }

  /** The server went away: drop every socket without unlinking any device. */
  async stopAll(): Promise<void> {
    await Promise.all([...this.accounts.keys()].map((id) => this.stop(id)))
  }

  /** The running account; with a generation, only when its socket is that generation. */
  private running(id: unknown, generation?: unknown): Account {
    if (!isAccountId(id)) throw new ProtocolError('bad_request', 'invalid account')
    const account = this.accounts.get(id)

    if (!account || account.stopped) throw new ProtocolError('not_started', 'account not started')
    if (generation !== undefined && account.generation !== generationOf(generation)) {
      throw new ProtocolError('stale', 'another attempt holds this number')
    }

    return account
  }

  private fence(id: string, generation: number): void {
    this.fences.set(id, Math.max(this.fences.get(id) ?? -1, generation))
  }

  private halt(account: Account): void {
    account.stopped = true
    if (this.accounts.get(account.id) === account || !this.accounts.has(account.id)) {
      this.mediaTypes.delete(account.id)
      this.mediaCache.forget(account.id)
    }
    this.cancelUploads(account)
    if (account.timer) clearTimeout(account.timer)
    for (const resolve of account.awaitingQr.splice(0)) resolve()
  }

  private waitForQr(account: Account): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        account.awaitingQr = account.awaitingQr.filter((entry) => entry !== done)
        reject(new ProtocolError('not_ready', 'connection not ready for pairing'))
      }, PAIRING_READY_MS)
      const done = () => {
        clearTimeout(timer)
        resolve()
      }

      if (account.qrReady && account.socket) done()
      else account.awaitingQr.push(done)
    })
  }

  private async open(account: Account): Promise<void> {
    const keys = this.keysFor(account.id, account.generation)
    const socket = await this.connect(account.id, keys)

    if (account.stopped) {
      await socket.end(undefined)

      return
    }
    account.socket = socket
    account.qrReady = false
    account.registered = keys.registered()
    socket.ev.on('connection.update', (update) => this.onConnection(account, socket, update))
    socket.ev.on('messaging-history.set', (history) => {
      if (account.socket === socket) this.emitHistory(account, history?.messages)
    })
    socket.ev.on('messages.upsert', (upsert) => {
      if (account.socket !== socket) return
      if (upsert?.type === 'append') this.emitHistory(account, upsert.messages)
      if (upsert?.type !== 'notify') return
      for (const message of upsert.messages ?? []) {
        const incoming = toIncoming(account.id, message)

        this.tally.add(incoming ? 'received' : `dropped_${dropReason(message)}`)
        if (!incoming) continue
        if (incoming.media && this.mediaTypes.get(account.id)?.has(incoming.media.type)) {
          this.mediaCache.put({
            account: account.id,
            chat: incoming.chat,
            generation: account.generation,
            id: incoming.id,
            message: downloadableOf(message, unwrap(message.message).content),
            media: incoming.media,
          })
        }
        this.emit('message.received', { ...incoming, generation: account.generation })
      }
    })
  }

  /**
   * Messages WhatsApp hands over after pairing or appends while the socket was away, as
   * `message.history`: the server keeps them without waking the bot or counting them unread.
   * Media stay metadata only, and nothing older than `HISTORY_DAYS` leaves the bridge.
   */
  private emitHistory(account: Account, messages: unknown): void {
    if (!Array.isArray(messages)) return
    const oldest = Date.now() / 1000 - HISTORY_DAYS * 86_400

    for (const message of messages) {
      // A live message without a date arrived now; one from history did not, so it stays out.
      if (
        sentSeconds((message as { messageTimestamp?: unknown })?.messageTimestamp) === undefined
      ) {
        this.tally.add('dropped_no_date')
        continue
      }
      const incoming = toIncoming(account.id, message)

      if (!incoming || incoming.timestamp < oldest) continue
      this.tally.add('history')
      this.emit('message.history', { ...incoming, generation: account.generation })
    }
  }

  private onConnection(account: Account, socket: SocketLike, update: any): void {
    if (account.socket !== socket || account.stopped) return
    if (typeof update?.qr === 'string') {
      account.qrReady = true
      this.emit('account.qr', {
        account: account.id,
        generation: account.generation,
        qr: update.qr,
      })
      for (const resolve of account.awaitingQr.splice(0)) resolve()
    }
    if (update?.connection === 'open') {
      this.tally.add('opened')
      account.attempts = 0
      account.registered = true
      this.setState(account, 'open', undefined, socket.user?.id)
    }
    if (update?.connection !== 'close') return
    const code = statusCode(update)

    this.tally.add(`closed_${code ?? 'none'}`)
    account.socket = undefined
    if (code === LOGGED_OUT) {
      this.halt(account)
      this.accounts.delete(account.id)
      this.pendingClear.set(account.id, account.generation)
      void this.clearRevoked(account.id)
      this.setState(account, 'logged-out', code)

      return
    }
    if (code === REPLACED) {
      this.halt(account)
      this.accounts.delete(account.id)
      this.setState(account, 'closed', code)

      return
    }
    this.setState(account, 'connecting', code)
    this.reconnect(account, code === RESTART_REQUIRED)
  }

  /** Deletes a revoked session, retrying until the server confirms; a start waits for it. */
  private async clearRevoked(id: string, attempt = 0): Promise<boolean> {
    const pending = this.pendingClear.get(id)

    if (pending === undefined) return true
    try {
      await this.keysFor(id, pending).clear()
      if (this.pendingClear.get(id) === pending) this.pendingClear.delete(id)

      return true
    } catch {
      const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** attempt)

      setTimeout(() => void this.clearRevoked(id, attempt + 1), delay)

      return false
    }
  }

  /** Reopens with a growing wait; a failed reopen (the server's vault, the network) waits longer. */
  private reconnect(account: Account, now: boolean): void {
    const attempt = account.attempts + 1
    const delay = now ? 0 : Math.min(MAX_BACKOFF_MS, 1000 * 2 ** (attempt - 1))

    account.attempts = attempt
    account.timer = setTimeout(() => {
      account.timer = undefined
      if (account.stopped) return
      this.open(account).catch(() => {
        if (!account.stopped) this.reconnect(account, false)
      })
    }, delay)
  }

  private setState(account: Account, state: AccountState, reason?: number, me?: string): void {
    account.state = state
    this.emit('account.state', {
      account: account.id,
      generation: account.generation,
      state,
      ...(reason === undefined ? {} : { reason }),
      ...(typeof me === 'string' ? { me } : {}),
    })
  }
}

function quoteOf(to: string, quote: unknown): unknown {
  if (!quote || typeof quote !== 'object') return undefined
  const { id, fromMe, participant, text } = quote as Record<string, unknown>

  if (typeof id !== 'string' || !/^[A-Za-z0-9]{1,64}$/.test(id)) {
    throw new ProtocolError('bad_request', 'invalid quote')
  }
  if (participant !== undefined && !isJid(participant)) {
    throw new ProtocolError('bad_request', 'invalid quote')
  }

  return {
    key: { remoteJid: to, id, fromMe: fromMe === true, ...(participant ? { participant } : {}) },
    message: { conversation: typeof text === 'string' ? text.slice(0, MAX_TEXT_LENGTH) : '' },
  }
}
