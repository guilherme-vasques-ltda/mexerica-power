// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { createHmac } from 'node:crypto'

import type { IncomingMessage } from './protocol'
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

/**
 * The content of received messages, kept only on the bot's computer in the sealed local store
 * (`chat:<chatKey>` for the address, `msg:<chatKey>:<id>` for the message). The server gets the
 * notice; a reply names the chat by its key and is resolved here.
 */
export class LocalInbox {
  constructor(
    private readonly store: SessionStore,
    private readonly noticeKey: Buffer,
  ) {}

  async keep(message: IncomingMessage): Promise<MessageNotice> {
    const generation = message.generation ?? 0
    const chatKey = chatKeyOf(this.noticeKey, message.chat)
    const content = {
      chat: message.chat,
      sender: message.sender,
      ...(message.pushName ? { pushName: message.pushName } : {}),
      ...(message.text !== undefined ? { text: message.text } : {}),
      ...(message.media ? { media: message.media } : {}),
      timestamp: message.timestamp,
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
    const values = await this.store.read(account, generation, names)

    return names.map((name) => {
      try {
        const text = values[name]

        return text ? (JSON.parse(text) as Record<string, unknown>) : null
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
      !/^[0-9A-Za-z_-]{1,128}$/.test(id) ||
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

  clear(account: string, generation: number): Promise<void> {
    return this.store.clear(account, generation)
  }
}
