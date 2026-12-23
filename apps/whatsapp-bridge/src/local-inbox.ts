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
/** How far ahead a message's time may be before it is a wrong clock, in seconds. */
const AHEAD = 86_400
/** The most the server keeps of one transcript. */
const MAX_TRANSCRIPT_CHARS = 200_000

/** A kept message whose own time is still to come, by the server's clock. */
export type AheadMessage = { generation: number; name: string }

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
      keptAt: Date.now() / 1000,
      // The age the owner's retention counts: history by its own time, the rest by its arrival.
      ...(history ? { history: true } : {}),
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
      keptAt: Date.now() / 1000,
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
   * Deletes what is kept of a chat forgotten at `since`, in seconds of this computer. What arrived
   * after that stays, and so do the messages in `keep`, which the server got after it. The address
   * goes with the last message, unless `keepChat`. A chat not kept here is already forgotten. What
   * the pairings before this one left here goes by the same rule.
   */
  async forget(
    account: string,
    generation: number,
    chatKey: unknown,
    since: number,
    keep: unknown,
    keepChat: unknown,
  ): Promise<void> {
    if (
      typeof chatKey !== 'string' ||
      !CHAT_KEY.test(chatKey) ||
      !Number.isFinite(since) ||
      !Array.isArray(keep)
    ) {
      throw new ProtocolError('bad_request', 'invalid chat to forget')
    }
    const kept = new Set<unknown>(keep)

    for (const attempt of await this.attemptsUpTo(account, generation)) {
      for (const name of await this.store.list(account, attempt)) {
        const [kind, chat, id] = name.split(':')

        if (kind === 'chat' || chat !== chatKey || kept.has(id)) continue
        const message = `msg:${chatKey}:${id}`
        const content = await this.content(account, attempt, message)

        if (!(Number(content?.keptAt) > since)) await this.drop(account, attempt, message)
      }
    }
    await this.dropEmptyChats(account, generation, keepChat === true ? [chatKey] : [], chatKey)
  }

  /** This pairing and the ones before it that left something here. */
  private async attemptsUpTo(account: string, generation: number): Promise<number[]> {
    const older = (await this.store.attempts(account)).filter((attempt) => attempt < generation)

    return [...older, generation]
  }

  /** What is kept under a message's name; null for one that does not open. */
  private content(
    account: string,
    generation: number,
    name: string,
  ): Promise<Record<string, unknown> | null> {
    return this.store
      .read(account, generation, [name])
      .then((values) => JSON.parse(values[name] ?? '{}') as Record<string, unknown>)
      .catch(() => null)
  }

  private drop(account: string, generation: number, name: string): Promise<void> {
    return this.store.write(account, generation, {
      [name]: null,
      [name.replace('msg:', 'transcript:')]: null,
    })
  }

  /**
   * Deletes the address of the chats, or of `only` one, with no message left and not in `keep`. No
   * reply goes through a pairing that ended, so there an address stays only with its messages.
   */
  async dropEmptyChats(
    account: string,
    generation: number,
    keep: unknown,
    only?: string,
  ): Promise<void> {
    if (!Array.isArray(keep)) throw new ProtocolError('bad_request', 'invalid chats to keep')
    for (const attempt of await this.attemptsUpTo(account, generation)) {
      const names = await this.store.list(account, attempt)
      const used = new Set<unknown>(attempt === generation ? keep : [])

      for (const name of names) if (name.startsWith('msg:')) used.add(name.split(':')[1])
      const gone = names.filter((name) => {
        const [kind, chat] = name.split(':')

        return kind === 'chat' && !used.has(chat) && (only === undefined || chat === only)
      })

      await this.store.write(account, attempt, Object.fromEntries(gone.map((name) => [name, null])))
    }
  }

  /**
   * Deletes the messages older than `before`, in seconds, with their transcripts, also of the
   * pairings before this one. Answers the ones from after `now`, the server's time, which an older
   * server does not give: their age is unknown until `ageFrom`.
   */
  async expire(
    account: string,
    generation: number,
    before: unknown,
    now: unknown = Number.MAX_SAFE_INTEGER,
  ): Promise<AheadMessage[]> {
    if (![before, now].every((time) => Number.isSafeInteger(time))) {
      throw new ProtocolError('bad_request', 'invalid time')
    }
    const ahead: AheadMessage[] = []

    for (const attempt of await this.attemptsUpTo(account, generation)) {
      for (const name of await this.store.list(account, attempt)) {
        if (!name.startsWith('msg:')) continue
        // One that does not open is left alone, and does not stop the others.
        const content = await this.content(account, attempt, name)
        const sent = Number(content?.timestamp)
        // The newer of the two: the clock of this computer may have been late when it arrived.
        const own = content?.history ? sent : Math.max(sent, Number(content?.keptAt ?? sent))
        const at = Number(content?.agedFrom ?? own)

        if (at < (before as number)) await this.drop(account, attempt, name)
        else if (at > (now as number) + AHEAD) ahead.push({ generation: attempt, name })
      }
    }

    return ahead
  }

  /** From here on these messages, if still kept, are as old as `now` says, not as they said. */
  async ageFrom(account: string, messages: AheadMessage[], now: unknown): Promise<void> {
    for (const { generation, name } of messages) {
      const content = await this.content(account, generation, name)

      if (content?.timestamp === undefined) continue
      await this.store.write(account, generation, {
        [name]: JSON.stringify({ ...content, agedFrom: now }),
      })
    }
  }

  /** Forgets everything kept for a number, also what the pairings before this one left. */
  async clear(account: string, generation: number): Promise<void> {
    for (const attempt of await this.attemptsUpTo(account, generation))
      await this.store.clear(account, attempt)
  }
}
