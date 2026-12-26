// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { accountHandlers, field } from './account-handlers'
import { Accounts, type Connect } from './accounts'
import { Peer } from './peer'
import {
  FrameReader,
  HOST_FEATURES,
  ProtocolError,
  type Frame,
  type IncomingMessage,
} from './protocol'
import { say } from './quiet'
import type { LocalInbox } from './local-inbox'
import { SessionKeys, type Codec } from './session'
import type { SessionStore } from './session-store'

export type HostConnection = { write(data: string): void; close(): void }

/**
 * The bridge as the bot's own computer runs it: one stream at a time, spoken to over the
 * host's tunnel by the server. There is no token handshake here — the tunnel is already
 * authenticated by the device credential, and the stream only ever reaches this computer.
 * The session lives in the local store; nothing is asked of the server. A received message
 * leaves only as a notice (no address, name or text); its content stays in the local inbox,
 * and a reply names the chat by the notice's key.
 */
export class HostBridge {
  readonly accounts: Accounts

  constructor(
    connect: Connect,
    codec: Codec,
    store: SessionStore,
    private readonly inbox: LocalInbox,
  ) {
    this.accounts = new Accounts(
      connect,
      (account, generation) => {
        void this.afterKept(() => inbox.drafts.restore(account, generation)).catch(() =>
          say('draft cleanup failed'),
        )

        return new SessionKeys(
          account,
          (_method, _params) => Promise.reject(new Error('session is local')),
          codec,
          generation,
          store,
        )
      },
      (event, payload) => this.emit(event, payload),
    )
  }

  private peer?: Peer

  /** Message events become notices; their content is kept here first, in arrival order. */
  private kept: Promise<void> = Promise.resolve()

  private emit(event: string, payload: unknown): void {
    if (event !== 'message.received' && event !== 'message.history') {
      this.peer?.event(event, payload)

      return
    }
    const message = payload as IncomingMessage

    this.kept = this.kept.then(() =>
      this.inbox.keep(message, event === 'message.history').then(
        (notice) => this.peer?.event(event, notice),
        () => say('local inbox write failed'),
      ),
    )
  }

  /** Runs `work` between two messages being kept, so it never meets one half written. */
  private async afterKept(work: () => Promise<void>): Promise<void> {
    const done = this.kept.then(work)

    this.kept = done.catch(() => undefined)
    await done
  }

  private attemptOf(params: unknown): { account: string; generation: number } {
    const { account, generation } = (params ?? {}) as Record<string, unknown>

    if (typeof account !== 'string' || typeof generation !== 'number') {
      throw new ProtocolError('bad_request', 'account and generation required')
    }

    return { account, generation }
  }

  /** The chat behind `chatKey` in a request; the server never names a chat address. */
  private async chatFor(params: unknown): Promise<string> {
    const p = (params ?? {}) as Record<string, unknown>

    if (typeof p.account !== 'string' || typeof p.generation !== 'number') {
      throw new ProtocolError('bad_request', 'account and generation required')
    }
    const chat = await this.inbox.chatOf(p.account, p.generation, p.chatKey)

    if (!chat) throw new ProtocolError('unknown_chat', 'no such chat on this computer')

    return chat
  }

  /** A reply to the chat behind a notice's key, for this attempt only. */
  private async replyTo(params: unknown): Promise<{ id: string }> {
    const p = (params ?? {}) as Record<string, unknown>
    const generation = p.generation

    if (typeof p.account !== 'string' || typeof generation !== 'number') {
      throw new ProtocolError('bad_request', 'account and generation required')
    }
    const to = await this.chatFor(params)

    return this.accounts.reply({
      account: p.account,
      generation,
      to,
      text: p.text,
      ...(p.quote ? { quote: p.quote } : {}),
    })
  }

  /** Feeds one tunnel stream; returns the feeder the stream calls with each chunk. */
  open(connection: HostConnection): (chunk: Uint8Array) => void {
    const reader = new FrameReader()

    this.peer = new Peer((data) => connection.write(data), this.handlers())
    const peer = this.peer

    return (chunk: Uint8Array) => {
      let frames: Frame[]

      try {
        frames = reader.push(chunk)
      } catch {
        peer.close()
        connection.close()

        return
      }
      for (const frame of frames) void peer.receive(frame)
    }
  }

  /** The tunnel stream ended: drop every socket, so nothing runs unwatched. */
  closed(): void {
    this.peer?.close()
    this.peer = undefined
    void this.accounts.stopAll()
  }

  private handlers() {
    return {
      ...accountHandlers(this.accounts),
      'inbox.draft': async (p: unknown) => {
        const { account, generation } = this.attemptOf(p)
        let text: string | undefined

        await this.afterKept(async () => {
          if (field(p, 'action') === 'write') await this.chatFor(p)
          text = await this.inbox.drafts.access(account, generation, p as Record<string, unknown>)
        })

        return { ok: true, text }
      },
      'account.logout': async (p: unknown) => {
        const id = field(p, 'account')
        const requested = field(p, 'generation')
        const generation =
          typeof requested === 'number' && Number.isSafeInteger(requested) && requested >= 0
            ? requested
            : typeof id === 'string'
              ? this.accounts.attempt(id)
              : undefined
        const result = await this.accounts.logout(id, requested)

        let left = !result.cleared

        // Unlinking forgets the session (in Accounts) and the kept content here.
        if (typeof id === 'string' && generation !== undefined) {
          await this.inbox
            .eachAttempt(id, generation, (attempt) => this.inbox.clear(id, attempt))
            .catch(() => {
              left = true
            })
        }
        if (left) {
          say('unlinked, but something kept here was not deleted')
          throw new ProtocolError('content_left', 'something kept here was not deleted')
        }

        return result
      },
      'message.replyTo': (p: unknown) => this.replyTo(p),
      'file.fetch': (p: unknown) => this.accounts.fetchFile(p),
      'message.fileTo': async (p: unknown) =>
        this.accounts.sendFile({ ...(p as object), to: await this.chatFor(p) }),
      'inbox.read': async (p: unknown) => {
        const params = (p ?? {}) as Record<string, unknown>

        if (typeof params.account !== 'string' || typeof params.generation !== 'number') {
          throw new ProtocolError('bad_request', 'account and generation required')
        }
        await this.chatFor(p)

        return {
          items: await this.inbox.read(
            params.account,
            params.generation,
            params.chatKey,
            params.ids,
          ),
        }
      },
      'inbox.keepSent': async (p: unknown) => {
        const params = (p ?? {}) as Record<string, unknown>

        if (typeof params.account !== 'string' || typeof params.generation !== 'number') {
          throw new ProtocolError('bad_request', 'account and generation required')
        }
        await this.inbox.keepSent(
          params.account,
          params.generation,
          params.chatKey,
          params.id,
          params.text,
          params.at,
        )

        return {}
      },
      'inbox.keepTranscript': async (p: unknown) => {
        const params = (p ?? {}) as Record<string, unknown>

        await this.chatFor(p)
        await this.inbox.keepTranscript(
          params.account as string,
          params.generation as number,
          params.chatKey,
          params.id,
          params.text,
        )

        return {}
      },
      'inbox.forget': async (p: unknown) => {
        const { account, generation } = this.attemptOf(p)
        const since = Date.now() / 1000 - Number(field(p, 'ago'))

        await this.afterKept(() =>
          this.inbox.eachAttempt(account, generation, (attempt) =>
            this.inbox.forget(
              account,
              attempt,
              field(p, 'chatKey'),
              since,
              field(p, 'keep'),
              // No reply goes through a pairing that ended: its address goes with the last message.
              attempt === generation && field(p, 'keepChat'),
            ),
          ),
        )

        return {}
      },
      'inbox.expire': async (p: unknown) => {
        const { account, generation } = this.attemptOf(p)

        const now = field(p, 'now')

        await this.inbox.eachAttempt(account, generation, async (attempt) => {
          const ahead = await this.inbox.expire(account, attempt, field(p, 'before'), now)
          const keepChats = attempt === generation ? field(p, 'keepChats') : []

          await this.afterKept(async () => {
            await this.inbox.ageFrom(account, attempt, ahead, now)
            await this.inbox.dropEmptyChats(account, attempt, keepChats)
          })
        })

        return {}
      },
      'host.features': () => ({ features: HOST_FEATURES }),
      'media.fetch': async (p: unknown) =>
        this.accounts.fetchMedia({ ...(p as object), chat: await this.chatFor(p) }),
      'contact.picture': async (p: unknown) =>
        this.accounts.picture(field(p, 'account'), field(p, 'generation'), await this.chatFor(p)),
    }
  }
}
