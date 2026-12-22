/* eslint-disable max-lines -- the file was at the limit; suspension adds its two guards */
import { BridgeClient, BridgeError } from './bridge-client'
import { listenInbox, reasonOf, sweepInbox } from './inbox-intake'
import {
  applyBridgeState,
  leave,
  liveAttempt,
  PAIRING_WINDOW_MS,
  PairingFeed,
  stopPending,
  turnOff,
} from './service-types'
import { retireSession } from './session-vault'

import type { BridgeEvents } from './bridge-client'
import type { WhatsappNumber } from './numbers'
import type { PairingEvent, ServiceDeps } from './service-types'

const SWEEP_MS = 10 * 60_000
const MAX_RETRY_MS = 60_000

/**
 * Keeps this server's link to the WhatsApp bridge and turns the bridge's events into the number
 * records. Several server copies may each hold a link: every copy gets every event, and the
 * record updates are idempotent. QR codes stay in memory only, for the app that asked.
 */
export class WhatsappService {
  private client?: BridgeClient
  private stopped = true
  private attempts = 0
  private retryTimer?: ReturnType<typeof setTimeout>
  private sweepTimer?: ReturnType<typeof setInterval>
  private readonly feed = new PairingFeed()
  private readonly now: () => Date

  constructor(private readonly deps: ServiceDeps) {
    this.now = deps.now ?? (() => new Date())
  }

  start(): void {
    if (!this.stopped) return
    this.stopped = false
    void this.link()
    this.sweepTimer = setInterval(() => {
      void this.sweep().catch(() => {
        this.log('whatsapp.sweep_failed')
      })
    }, SWEEP_MS)
    this.sweepTimer.unref?.()
  }

  stop(): void {
    this.stopped = true
    if (this.retryTimer) clearTimeout(this.retryTimer)
    if (this.sweepTimer) clearInterval(this.sweepTimer)
    this.client?.close()
    this.client = undefined
  }

  connected(): boolean {
    return Boolean(this.client)
  }

  /**
   * Opens the pairing window as a new generation: the bridge replaces any older socket of the
   * number, starts from an empty session, and the QR flows to subscribers of this generation.
   */
  async startPairing(number: WhatsappNumber): Promise<WhatsappNumber> {
    const client = this.bridge()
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
    await retireSession(this.deps.vault, number.botId, number.generation)
    await client.request('account.start', { account: number.botId, generation })

    return updated
  }

  async pairingCode(botId: string, generation: number, phone: string): Promise<string> {
    const answer = (await this.bridge().request('account.pairingCode', {
      account: botId,
      generation,
      phone,
    })) as { code?: unknown }

    if (typeof answer.code !== 'string') throw new BridgeError('bad_answer', 'no code')

    return answer.code
  }

  /**
   * Unlinks the device of this generation, or else stops its socket; the bridge leaves a newer
   * attempt alone and refuses any later start of this one. Only after the bridge confirmed are the
   * session deleted and the number off; without the bridge this throws and changes nothing.
   */
  async disconnect(number: WhatsappNumber, wipe: boolean): Promise<{ unlinked: boolean }> {
    const client = this.bridge()
    const target = { account: number.botId, generation: number.generation }
    const unlinked = await client
      .request('account.logout', target)
      .then(() => true)
      .catch(() => false)

    if (!unlinked) await client.request('account.stop', target)
    await this.forget(number, wipe)

    return { unlinked }
  }

  /** Turns the number off here only; the phone may still list the device until removed there. */
  async forget(number: WhatsappNumber, wipe = false): Promise<void> {
    await turnOff(this.deps, number, wipe, !this.client)
    this.feed.forget(number.botId)
    this.feed.publish(number.botId, {
      type: 'state',
      generation: number.generation,
      state: 'off',
      maskedNumber: null,
    })
  }

  /** Live pairing events for one bot; the last QR (under a minute old) is replayed first. */
  subscribe(
    botId: string,
    generation: number,
    listener: (event: PairingEvent) => void,
  ): () => void {
    return this.feed.subscribe(botId, generation, listener)
  }

  /** Closes expired pairings, drops numbers of gone bots or owners, re-holds linked numbers. */
  async sweep(): Promise<void> {
    if (this.client) await stopPending(this.deps.numbers, this.client)
    await sweepInbox(this.deps, this.now())
    for await (const number of this.deps.numbers.all()) {
      try {
        if (!(await this.deps.botAlive(number))) {
          if (!(await leave(this.deps, number, () => this.disconnect(number, true)))) continue
          this.log('whatsapp.number_removed_with_bot')
          continue
        }
        if (number.state === 'pairing' && this.pairingExpired(number)) {
          await this.disconnect(number, false)
        } else if (
          (number.state === 'connected' || number.state === 'reconnecting') &&
          !(await this.deps.suspended?.(number))
        ) {
          await this.client?.request('account.start', {
            account: number.botId,
            generation: number.generation,
          })
        }
      } catch {
        this.log('whatsapp.sweep_number_failed')
      }
    }
  }

  pairingExpired(number: WhatsappNumber): boolean {
    return !number.pairingUntil || number.pairingUntil.getTime() <= this.now().getTime()
  }

  bridge(): BridgeClient {
    if (!this.client) throw new BridgeError('bridge_unavailable', 'WhatsApp bridge not connected')

    return this.client
  }

  private async link(): Promise<void> {
    if (this.stopped) return
    const client = new BridgeClient({
      dial: this.deps.dial,
      token: this.deps.token,
      vault: this.deps.vault,
      admit: liveAttempt(this.deps.numbers),
    })

    client.on('account.qr', (event) => void this.onQr(event))
    client.on('account.state', (event) => void this.onState(event).catch(() => {}))
    client.on('account.state', (event) => this.deps.onAccountState?.(client, event))
    listenInbox(client, this.deps)
    client.onClose = () => {
      if (this.client !== client) return
      this.client = undefined
      this.retry()
    }
    try {
      await client.connect()
    } catch {
      client.close()
      this.retry()

      return
    }
    if (this.stopped) {
      client.close()

      return
    }
    this.client = client
    this.attempts = 0
    this.log('whatsapp.bridge_connected')
    void this.resumeUntilDone(client)
  }

  /** The database may not be ready when the bridge is; retries until every number is back. */
  private async resumeUntilDone(client: BridgeClient, attempt = 0): Promise<void> {
    if (this.client !== client) return
    const reason = await this.resume(client).catch(reasonOf)

    if (reason === null) return
    this.log('whatsapp.resume_failed', { reason, attempt })
    const delay = Math.min(MAX_RETRY_MS, 1000 * 2 ** Math.min(attempt, 6))
    const timer = setTimeout(() => void this.resumeUntilDone(client, attempt + 1), delay)

    timer.unref?.()
  }

  private retry(): void {
    if (this.stopped) return
    this.attempts++
    const delay = Math.min(MAX_RETRY_MS, 1000 * 2 ** Math.min(this.attempts - 1, 6))

    this.retryTimer = setTimeout(() => void this.link(), delay)
  }

  /** After a (re)link, every linked or pairing number goes back to the bridge; null, or why not. */
  private async resume(client: BridgeClient): Promise<string | null> {
    let reason = (await stopPending(this.deps.numbers, client)) ? null : 'stop_pending'

    for (const number of await this.deps.numbers.live()) {
      try {
        if (!(await this.deps.botAlive(number))) {
          await this.disconnect(number, true)
          this.log('whatsapp.number_removed_with_bot')
        } else if (number.state === 'pairing' && this.pairingExpired(number)) {
          await this.disconnect(number, false)
        } else if (!(await this.deps.suspended?.(number))) {
          await client.request('account.start', {
            account: number.botId,
            generation: number.generation,
          })
        }
      } catch (error) {
        reason ??= reasonOf(error)
      }
    }

    return reason
  }

  private async onQr({ account, generation = 0, qr }: BridgeEvents['account.qr']): Promise<void> {
    const number = await this.deps.numbers.get(account)

    if (number?.state !== 'pairing' || number.generation !== generation) return
    if (this.pairingExpired(number)) {
      await this.disconnect(number, false)

      return
    }
    this.feed.publish(account, { type: 'qr', generation, qr })
  }

  /** Every copy gets every event: an earlier generation's is ignored; see `applyBridgeState`. */
  private async onState(event: BridgeEvents['account.state']): Promise<void> {
    const number = await this.deps.numbers.get(event.account)
    const generation = event.generation ?? 0

    if (!number || number.state === 'off' || number.generation !== generation) return

    if (event.state === 'open') {
      if (number.state === 'pairing' && this.pairingExpired(number)) {
        await this.disconnect(number, false)

        return
      }
      this.feed.forget(event.account)
    }
    const next = await applyBridgeState(this.deps, number, event, this.now())

    if (next) {
      this.feed.publish(event.account, {
        type: 'state',
        generation,
        state: next.state,
        maskedNumber: next.maskedNumber,
      })
    }
  }

  private log(event: string, fields?: Record<string, unknown>): void {
    this.deps.log?.(event, fields)
  }
}
