// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the host service keeps pairing, state and notices together */
//
// The WhatsApp service when the bridge lives on the bot's computer (MEP-397): one tunnel
// stream per number to that computer, notices in, orders out. The server keeps the number
// record, the pairing window and the wake intent — never the session, never the text.
import { BridgeError } from './bridge-client'
import { botHost, hostBridgeClient, hostSupportsWhatsapp } from './host-client'
import { goneThere, hostMediaBridge, noticeMedia } from './host-media'
import { sweepInbox, takeMedia } from './inbox-intake'
import { PAIRING_WINDOW_MS, PairingFeed } from './service-types'
import { chosenRetentionOf } from './settings'

import type { BridgeClient, BridgeEvents } from './bridge-client'
import type { HostNoticeInbox, MessageNotice } from './host-inbox'
import type { WhatsappNumber } from './numbers'
import type { NumberStore } from './numbers'
import type { Disconnected } from './routes'
import type { PairingEvent, ServiceDeps } from './service-types'
import type { Suspension } from './suspension'

export type HostServiceDeps = Pick<ServiceDeps, 'transcribe' | 'store' | 'onAccountState'> & {
  numbers: NumberStore
  notices: HostNoticeInbox
  botAlive(number: WhatsappNumber): Promise<boolean>
  /** True while the plugin platform has a number switched off: it is not reopened, nor fed. */
  suspended?: Suspension
  now?: () => Date
  log?: (event: string, fields?: Record<string, unknown>) => void
}

const SWEEP_MS = 10 * 60_000

/** The bridge can delete a chat, or what is past the retention; an older one is never asked. */
export const FORGET_FEATURE = 'inbox.forget'
/** How often a bot computer goes through all it keeps for what is past the retention. */
const EXPIRE_EVERY_MS = 6 * 60 * 60_000
const EXPIRE_TIMEOUT_MS = 2 * 60_000

export class HostWhatsappService {
  private readonly clients = new Map<string, BridgeClient>()
  private readonly opening = new Map<string, Promise<BridgeClient>>()
  private stopped = true
  private sweepTimer?: ReturnType<typeof setInterval>
  private readonly feed = new PairingFeed()
  private readonly expiredAt = new Map<string, number>()
  private readonly now: () => Date

  constructor(private readonly deps: HostServiceDeps) {
    this.now = deps.now ?? (() => new Date())
  }

  start(): void {
    if (!this.stopped) return
    this.stopped = false
    this.sweepTimer = setInterval(() => {
      void this.sweep().catch(() => this.log('whatsapp.host_sweep_failed'))
    }, SWEEP_MS)
    this.sweepTimer.unref?.()
  }

  stop(): void {
    this.stopped = true
    if (this.sweepTimer) clearInterval(this.sweepTimer)
    for (const client of this.clients.values()) client.close()
    this.clients.clear()
    this.opening.clear()
  }

  /** Whether this bot's computer can take WhatsApp orders right now. */
  async hostReady(number: Pick<WhatsappNumber, 'botId' | 'ownerId' | 'teamId'>): Promise<boolean> {
    const ref = await botHost(number)

    return Boolean(ref && (await hostSupportsWhatsapp(ref)))
  }

  /** The live bridge client of one bot, opened on first use; null while its computer is away. */
  async clientFor(number: WhatsappNumber): Promise<BridgeClient | null> {
    const live = this.clients.get(number.botId)

    if (live) return live
    const pending = this.opening.get(number.botId)

    if (pending) return pending.catch(() => null)
    const opened = this.open(number).finally(() => this.opening.delete(number.botId))

    this.opening.set(number.botId, opened)

    return opened.catch(() => null)
  }

  private async open(number: WhatsappNumber): Promise<BridgeClient> {
    const ref = await botHost(number)

    if (!ref || !(await hostSupportsWhatsapp(ref))) {
      throw new BridgeError('host_offline', 'the bot computer has no WhatsApp bridge')
    }
    const client = hostBridgeClient(ref)

    // Frames from this computer are not trusted to name their bot: an event whose
    // account is not this tunnel's bot is dropped before it touches any record.
    client.on('account.qr', (event) => void this.onQr(number.botId, event))
    client.on('account.state', (event) => {
      void this.onState(number.botId, event).catch(() => {})
      if (event.account === number.botId) this.deps.onAccountState?.(hostMediaBridge(client), event)
    })
    client.on('message.received', (event) => void this.onNotice(number.botId, event, false))
    client.on('message.history', (event) => void this.onNotice(number.botId, event, true))
    client.onClose = () => {
      if (this.clients.get(number.botId) === client) this.clients.delete(number.botId)
    }
    await client.connect()
    this.clients.set(number.botId, client)
    await client
      .request('account.start', {
        account: number.botId,
        generation: number.generation,
      })
      .catch(() => undefined)
    this.log('whatsapp.host_bridge_connected')

    return client
  }

  async startPairing(number: WhatsappNumber): Promise<WhatsappNumber> {
    const generation = number.generation + 1
    const updated = await this.deps.numbers.updateIf(
      number.botId,
      { states: ['off', 'pairing', 'needs-reconnect'], generation: number.generation },
      {
        state: 'pairing',
        pairingUntil: new Date(this.now().getTime() + PAIRING_WINDOW_MS),
        generation,
      },
    )

    if (!updated) throw new BridgeError('changed', 'the number changed meanwhile')
    this.feed.forget(number.botId)
    const client = await this.clientFor(updated)

    if (!client) {
      throw new BridgeError(
        'host_offline',
        'the bot computer is offline; turn it on to connect WhatsApp',
      )
    }
    await client.request('account.start', { account: number.botId, generation })

    return updated
  }

  async pairingCode(botId: string, generation: number, phone: string): Promise<string> {
    const number = await this.deps.numbers.get(botId)
    const client = number ? await this.clientFor(number) : null

    if (!client) throw new BridgeError('host_offline', 'the bot computer is offline')

    const answer = (await client.request('account.pairingCode', {
      account: botId,
      generation,
      phone,
    })) as { code?: unknown }

    if (typeof answer.code !== 'string') throw new BridgeError('bad_answer', 'no code')

    return answer.code
  }

  async disconnect(number: WhatsappNumber, wipe: boolean): Promise<Disconnected> {
    const client = await this.clientFor(number).catch(() => null)
    let unlinked = false
    let contentLeft = false

    if (client) {
      unlinked = await client
        .request('account.logout', { account: number.botId, generation: number.generation })
        .then(() => true)
        .catch((error: unknown) => {
          // The bridge says so only once WhatsApp unlinked it.
          contentLeft = (error as { code?: unknown } | null)?.code === 'content_left'

          return contentLeft
        })
      if (!unlinked) {
        await client
          .request('account.stop', { account: number.botId, generation: number.generation })
          .catch(() => undefined)
      }
    }
    await this.forget(number, wipe)

    return { unlinked, ...(contentLeft ? { contentLeft: true as const } : {}) }
  }

  async forget(number: WhatsappNumber, wipe = false): Promise<void> {
    this.feed.forget(number.botId)
    if (wipe) {
      await this.deps.notices.wipe(number.botId, number.generation)
      await this.deps.numbers.remove(number.botId, number.generation)
    } else {
      await this.deps.numbers.updateIf(
        number.botId,
        {
          states: ['off', 'pairing', 'connected', 'reconnecting', 'needs-reconnect'],
          generation: number.generation,
        },
        {
          state: 'off',
          maskedNumber: null,
          pairedAt: null,
          pairingUntil: null,
          generation: number.generation + 1,
        },
      )
    }
    this.feed.publish(number.botId, {
      type: 'state',
      generation: number.generation,
      state: 'off',
      maskedNumber: null,
    })
  }

  subscribe(
    botId: string,
    generation: number,
    listener: (event: PairingEvent) => void,
  ): () => void {
    return this.feed.subscribe(botId, generation, listener)
  }

  /** The client of one bot for the bot's tools and pictures; null while its computer is away. */
  async bridgeFor(botId: string): Promise<BridgeClient | null> {
    const number = await this.deps.numbers.get(botId)

    return number ? this.clientFor(number) : null
  }

  /** The bridge to ask for one linked bot's media; null while its computer or number is away. */
  async mediaBridge(botId: string): Promise<ReturnType<typeof hostMediaBridge> | null> {
    const number = await this.deps.numbers.get(botId)

    if (number?.state !== 'connected' && number?.state !== 'reconnecting') return null
    if (await this.deps.suspended?.(number)) return null
    const client = await this.clientFor(number)

    return client && hostMediaBridge(client)
  }

  /**
   * Has the bot computer delete the chats and transcripts forgotten here and, now and then, every message past
   * the retention the owner picked. While that computer is away, or its bridge is older, the
   * chats stay noted for a later sweep.
   */
  async tidy(botId: string): Promise<void> {
    const number = await this.deps.numbers.get(botId)

    if (number?.state !== 'connected' && number?.state !== 'reconnecting') return
    if (await this.deps.suspended?.(number)) return
    const client = await this.clientFor(number)

    if (!client?.features.has(FORGET_FEATURE)) return
    const at = { account: botId, generation: number.generation }
    // What that computer could not delete is asked again later, and does not hold the rest.
    const asked = (method: string, params: object, timeoutMs?: number) =>
      client.request(method, { ...at, ...params }, timeoutMs).then(
        () => true,
        (error: unknown) => {
          if ((error as { code?: unknown } | null)?.code !== 'internal') throw error
          this.log('whatsapp.host_tidy_incomplete')

          return false
        },
      )

    for (const { id, at: forgottenAt, ...chat } of await this.deps.notices.forgotten(botId)) {
      // How long ago, and not when: the clock of that computer may be another.
      const ago = Math.max(0, this.now().getTime() - forgottenAt.getTime()) / 1000

      if (await asked('inbox.forget', { ...chat, ago }))
        await this.deps.notices.forgottenThere(botId, id)
    }
    for (const transcript of await this.deps.notices.forgottenTranscripts(botId)) {
      const { chatKey, waId: id } = transcript

      const settled = await asked('inbox.keepTranscript', { chatKey, id, text: null }).catch(
        (error: unknown) => {
          if (!goneThere(error)) throw error

          return true
        },
      )

      if (settled) await this.deps.notices.transcriptForgottenThere(botId, transcript)
    }
    const now = this.now().getTime()
    const days = chosenRetentionOf(number)

    if (days === null || now - (this.expiredAt.get(botId) ?? 0) < EXPIRE_EVERY_MS) return
    const seconds = Math.floor(now / 1000)
    const before = seconds - days * 86_400

    const keepChats = await this.deps.notices.chatKeys(botId)

    await asked('inbox.expire', { before, now: seconds, keepChats }, EXPIRE_TIMEOUT_MS)
    this.expiredAt.set(botId, now)
  }

  async sweep(): Promise<void> {
    // Host mode kept everything until now: only a time the owner picked deletes anything.
    await sweepInbox(
      { numbers: this.deps.numbers, inbox: this.deps.notices },
      this.now(),
      chosenRetentionOf,
    )
    for await (const number of this.deps.numbers.all()) {
      try {
        if (!(await this.deps.botAlive(number))) {
          await this.disconnect(number, true)
          this.log('whatsapp.number_removed_with_bot')

          continue
        }
        if (number.state === 'pairing' && this.pairingExpired(number)) {
          await this.disconnect(number, false)
        } else if (
          (number.state === 'connected' || number.state === 'reconnecting') &&
          !(await this.deps.suspended?.(number))
        ) {
          const client = await this.clientFor(number)

          await client?.request('account.start', {
            account: number.botId,
            generation: number.generation,
          })
          await this.tidy(number.botId)
        }
      } catch {
        this.log('whatsapp.host_sweep_number_failed')
      }
    }
  }

  pairingExpired(number: WhatsappNumber): boolean {
    return !number.pairingUntil || number.pairingUntil.getTime() <= this.now().getTime()
  }

  private async onQr(
    botId: string,
    { account, generation = 0, qr }: BridgeEvents['account.qr'],
  ): Promise<void> {
    if (account !== botId) return
    const number = await this.deps.numbers.get(account)

    if (number?.state !== 'pairing' || number.generation !== generation) return
    if (this.pairingExpired(number)) {
      await this.disconnect(number, false)

      return
    }
    this.feed.publish(account, { type: 'qr', generation, qr })
  }

  private async onState(botId: string, event: BridgeEvents['account.state']): Promise<void> {
    if (event.account !== botId) return
    const number = await this.deps.numbers.get(event.account)
    const generation = event.generation ?? 0

    if (!number || number.state === 'off' || number.generation !== generation) return
    if (event.state === 'open') {
      if (number.state === 'pairing' && this.pairingExpired(number)) {
        await this.disconnect(number, false)

        return
      }
      this.feed.forget(event.account)
      const next = await this.deps.numbers.updateIf(
        number.botId,
        { states: ['pairing', 'connected', 'reconnecting'], generation },
        { state: 'connected', pairedAt: number.pairedAt ?? this.now(), pairingUntil: null },
      )

      if (next) {
        this.feed.publish(event.account, {
          type: 'state',
          generation,
          state: next.state,
          maskedNumber: next.maskedNumber,
        })
      }

      return
    }
    if (event.state === 'connecting' || event.state === 'closed') {
      await this.deps.numbers.updateIf(
        number.botId,
        { states: ['connected'], generation },
        { state: 'reconnecting' },
      )

      return
    }
    const next = await this.deps.numbers.updateIf(
      number.botId,
      { states: ['connected', 'reconnecting'], generation },
      { state: 'needs-reconnect', pairingUntil: null },
    )

    if (next) {
      this.feed.publish(event.account, {
        type: 'state',
        generation,
        state: next.state,
        maskedNumber: next.maskedNumber,
      })
    }
  }

  private async onNotice(
    botId: string,
    event: BridgeEvents['message.received'],
    history: boolean,
  ): Promise<void> {
    if (event.account !== botId) return
    const number = await this.deps.numbers.get(event.account)

    if (!number || number.generation !== (event.generation ?? 0)) return
    const linked = history
      ? ['connected', 'reconnecting', 'pairing'].includes(number.state)
      : ['connected', 'reconnecting'].includes(number.state)

    if (!linked || (await this.deps.suspended?.(number))) return
    const media = noticeMedia(event.media)
    const chatKey = event.chatKey ?? ''
    const notice: MessageNotice = {
      account: event.account,
      generation: event.generation,
      id: event.id,
      chatKey,
      fromMe: event.fromMe,
      group: event.group,
      kind: event.kind,
      ...(media ? { media: { type: media.type, seconds: media.seconds } } : {}),
      timestamp: event.timestamp,
      ...(history ? { history: true } : {}),
    }
    const now = this.now()
    const wakes = !history && !event.fromMe

    const stored = await this.deps.notices
      .receiveNotice(number.botId, notice, now, {
        generation: number.generation,
        ...(history ? { history: true as const } : {}),
        ...(wakes
          ? {
              wake: {
                generation: number.generation,
                mode: 'each-message',
                replyTo: number.replyTo ?? [],
              },
            }
          : {}),
      })
      .catch(() => false)

    // From here on the chat is named by its key, as the media code names a chat.
    if (stored && !history) await takeMedia(this.deps, number, { ...event, chat: chatKey, media })
  }

  private log(event: string, fields?: Record<string, unknown>): void {
    this.deps.log?.(event, fields)
  }
}
