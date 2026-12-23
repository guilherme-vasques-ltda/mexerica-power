// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { createHmac } from 'node:crypto'

import { ProtocolError, type IncomingMessage } from './protocol'
import type { SessionStore } from './session-store'

/** What leaves this computer for a received message: no address, name, text or file name. */
export type MessageNotice = {
  account: string
  generation?: number
  id: string
  /** HMAC of the chat under this computer's key: the server can group, never read. */
  chatKey: string
  fromMe: boolean
  group: boolean
  kind: 'text' | 'other'
  media?: { type: string; seconds: number; bytes: number }
  timestamp: number
}

export function chatKeyOf(noticeKey: Buffer, chat: string): string {
  return createHmac('sha256', noticeKey).update(`mexerica-whatsapp-notice\n${chat}`).digest('hex')
}

const CHAT_KEY = /^[a-f0-9]{64}$/
const MESSAGE_ID = /^[0-9A-Za-z_-]{1,128}$/
/** The most the server keeps of one transcript. */
const MAX_TRANSCRIPT_CHARS = 200_000

/**
 * The content of received messages, kept only on the bot's computer in the sealed local store
 * (`chat:<chatKey>` for the address, `msg:<chatKey>:<id>` for the message and
 * `transcript:<chatKey>:<id>` for what its audio or video says). The server gets the notice; a
 * reply names the chat by its key and is resolved here.
 */
export class LocalInbox {
  constructor(
    private readonly store: SessionStore,
    private readonly noticeKey: Buffer,
  ) {}

  async keep(message: IncomingMessage, history = false): Promise<MessageNotice> {
    const generation = message.generation ?? 0
    const chatKey = chatKeyOf(this.noticeKey, message.chat)
    const content = {
      chat: message.chat,
      sender: message.sender,
      ...(message.pushName ? { pushName: message.pushName } : {}),
      ...(message.text !== undefined ? { text: message.text } : {}),
      ...(message.media ? { media: message.media } : {}),
      timestamp: message.timestamp,
      // The age the owner's retention counts: history by its own time, the rest by its arrival.
      ...(history ? {} : { keptAt: Math.floor(Date.now() / 1000) }),
      fromMe: message.fromMe,
    }

    await this.store.write(message.account, generation, {
      [`chat:${chatKey}`]: message.chat,
      [`msg:${chatKey}:${message.id}`]: JSON.stringify(content),
    })

    return {
      account: message.account,
      generation: message.generation,
      id: message.id,
      chatKey,
      fromMe: message.fromMe,
      group: message.group,
      kind: message.kind,
      ...(message.media
        ? {
            media: {
              type: message.media.type,
              seconds: message.media.seconds,
              bytes: message.media.bytes,
            },
          }
        : {}),
      timestamp: message.timestamp,
    }
  }

  /** The chat address behind a key this computer handed out; null for any other key. */
  async chatOf(account: string, generation: number, chatKey: unknown): Promise<string | null> {
    if (typeof chatKey !== 'string' || !CHAT_KEY.test(chatKey)) return null
    const values = await this.store.read(account, generation, [`chat:${chatKey}`])

    return values[`chat:${chatKey}`] ?? null
  }

  /** Kept content of some messages of one chat, by WhatsApp id; missing ones come back null. */
  async read(
    account: string,
    generation: number,
    chatKey: unknown,
    ids: unknown,
  ): Promise<Array<Record<string, unknown> | null>> {
    if (
      typeof chatKey !== 'string' ||
      !CHAT_KEY.test(chatKey) ||
      !Array.isArray(ids) ||
      ids.length > 100
    ) {
      throw new Error('invalid read')
    }
    const names = ids.map((id) => `msg:${chatKey}:${String(id)}`)
    const transcripts = ids.map((id) => `transcript:${chatKey}:${String(id)}`)
    const values = await this.store.read(account, generation, [...names, ...transcripts])

    return names.map((name, index) => {
      try {
        const text = values[name]
        const transcript = values[transcripts[index]!]

        if (!text) return null

        return {
          ...(JSON.parse(text) as Record<string, unknown>),
          ...(transcript ? { transcript } : {}),
        }
      } catch {
        return null
      }
    })
  }

  /** A reply the bot sent, kept here so a later read shows it like any other message. */
  async keepSent(
    account: string,
    generation: number,
    chatKey: unknown,
    id: unknown,
    text: unknown,
    at: unknown,
  ): Promise<void> {
    if (
      typeof chatKey !== 'string' ||
      !CHAT_KEY.test(chatKey) ||
      typeof id !== 'string' ||
      !MESSAGE_ID.test(id) ||
      typeof text !== 'string'
    ) {
      throw new Error('invalid sent reply')
    }
    const chat = await this.chatOf(account, generation, chatKey)

    if (!chat) throw new Error('unknown chat')
    const content = {
      chat,
      sender: chat,
      text,
      timestamp: typeof at === 'number' && Number.isFinite(at) ? at : Math.floor(Date.now() / 1000),
      fromMe: true,
    }

    await this.store.write(account, generation, {
      [`msg:${chatKey}:${id}`]: JSON.stringify(content),
    })
  }

  /** What a kept message's audio or video says; null forgets it. A message not kept has none. */
  async keepTranscript(
    account: string,
    generation: number,
    chatKey: unknown,
    id: unknown,
    text: unknown,
  ): Promise<void> {
    if (
      typeof chatKey !== 'string' ||
      !CHAT_KEY.test(chatKey) ||
      typeof id !== 'string' ||
      !MESSAGE_ID.test(id) ||
      (text !== null && (typeof text !== 'string' || text.length > MAX_TRANSCRIPT_CHARS))
    ) {
      throw new ProtocolError('bad_request', 'invalid transcript')
    }
    const message = `msg:${chatKey}:${id}`
    const kept = await this.store.read(account, generation, [message])

    if (!kept[message]) throw new ProtocolError('unknown_message', 'no such message here')
    await this.store.write(account, generation, { [`transcript:${chatKey}:${id}`]: text })
  }

  /**
   * Deletes what is kept of a chat but the messages in `keep`, which came after it was forgotten,
   * and its address too unless `keepChat`. A chat not kept here is already forgotten.
   */
  async forget(
    account: string,
    generation: number,
    chatKey: unknown,
    keep: unknown,
    keepChat: unknown,
  ): Promise<void> {
    if (typeof chatKey !== 'string' || !CHAT_KEY.test(chatKey) || !Array.isArray(keep)) {
      throw new ProtocolError('bad_request', 'invalid chat to forget')
    }
    const kept = new Set<unknown>(keep)
    const gone = (await this.store.list(account, generation)).filter((name) => {
      const [kind, chat, id] = name.split(':')

      return chat === chatKey && (kind === 'chat' ? keepChat !== true : !kept.has(id))
    })

    await this.store.write(
      account,
      generation,
      Object.fromEntries(gone.map((name) => [name, null])),
    )
  }

  /** Deletes the messages older than `before`, in seconds, with their transcripts. */
  async expire(account: string, generation: number, before: unknown): Promise<void> {
    if (typeof before !== 'number' || !Number.isSafeInteger(before)) {
      throw new ProtocolError('bad_request', 'invalid time')
    }
    for (const name of await this.store.list(account, generation)) {
      if (!name.startsWith('msg:')) continue
      const at = await this.store
        .read(account, generation, [name])
        .then((values) => {
          const content = JSON.parse(values[name] ?? '{}') as Record<string, unknown>

          return Number(content.keptAt ?? content.timestamp)
        })
        // One that does not open is left alone, and does not stop the others.
        .catch(() => NaN)

      if (at < before) {
        await this.store.write(account, generation, {
          [name]: null,
          [name.replace('msg:', 'transcript:')]: null,
        })
      }
    }
  }

  clear(account: string, generation: number): Promise<void> {
    return this.store.clear(account, generation)
  }
}
