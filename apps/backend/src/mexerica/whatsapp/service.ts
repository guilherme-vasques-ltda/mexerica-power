import { BridgeClient, BridgeError } from './bridge-client'
import { PAIRING_WINDOW_MS, PairingFeed } from './service-types'
import { maskNumber } from './settings'

import type { BridgeEvents } from './bridge-client'
import type { WhatsappNumber } from './numbers'
import type { PairingEvent, ServiceDeps } from './service-types'

export { PAIRING_WINDOW_MS } from './service-types'
export type { PairingEvent, ServiceDeps } from './service-types'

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

  /** Opens the pairing window: the bridge starts the socket and the QR flows to subscribers. */
  async startPairing(number: WhatsappNumber): Promise<WhatsappNumber> {
    const until = new Date(this.now().getTime() + PAIRING_WINDOW_MS)
    const updated = await this.deps.numbers.update(number.botId, {
      state: 'pairing',
      pairingUntil: until,
    })

    await this.bridge().request('account.start', { account: number.botId })
    this.feed.forget(number.botId)

    return updated ?? number
  }

  async pairingCode(botId: string, phone: string): Promise<string> {
    const answer = (await this.bridge().request('account.pairingCode', {
      account: botId,
      phone,
    })) as { code?: unknown }

    if (typeof answer.code !== 'string') throw new BridgeError('bad_answer', 'no code')

    return answer.code
  }

  /**
   * Unlinks the device when the socket is open, otherwise stops the socket; only once the bridge
   * confirmed is the sealed session deleted and the number turned off. Without the bridge this
   * throws and nothing changes, so a socket is never left running behind an "off" number.
   * `unlinked` says whether WhatsApp was told.
   */
  async disconnect(number: WhatsappNumber, wipe: boolean): Promise<{ unlinked: boolean }> {
    const client = this.bridge()
    let unlinked = false

    if (number.state === 'connected') {
      unlinked = await client
        .request('account.logout', { account: number.botId })
        .then(() => true)
        .catch(() => false)
    }
    if (!unlinked) await client.request('account.stop', { account: number.botId })
    await this.deps.vault.clear(number.botId)
    this.feed.forget(number.botId)
    if (wipe) await this.deps.numbers.remove(number.botId)
    else {
      await this.deps.numbers.update(number.botId, {
        state: 'off',
        maskedNumber: null,
        pairedAt: null,
        pairingUntil: null,
      })
    }
    this.feed.publish(number.botId, { type: 'state', state: 'off', maskedNumber: null })

    return { unlinked }
  }

  /** Live pairing events for one bot; the last QR (under a minute old) is replayed first. */
  subscribe(botId: string, listener: (event: PairingEvent) => void): () => void {
    return this.feed.subscribe(botId, listener)
  }

  /**
   * Closes expired pairing windows, removes numbers of deleted bots or departed owners, and asks
   * the bridge to hold every linked number again (a no-op for those it holds).
   */
  async sweep(): Promise<void> {
    for await (const number of this.deps.numbers.all()) {
      try {
        if (!(await this.deps.botAlive(number))) {
          if (number.state === 'off' || number.state === 'needs-reconnect') {
            await this.deps.vault.clear(number.botId)
            await this.deps.numbers.remove(number.botId)
          } else await this.disconnect(number, true)
          this.log('whatsapp.number_removed_with_bot')
          continue
        }
        if (number.state === 'pairing' && this.pairingExpired(number)) {
          await this.disconnect(number, false)
        } else if (number.state === 'connected' || number.state === 'reconnecting') {
          await this.client?.request('account.start', { account: number.botId })
        }
      } catch {
        this.log('whatsapp.sweep_number_failed')
      }
    }
  }

  pairingExpired(number: WhatsappNumber): boolean {
    return !number.pairingUntil || number.pairingUntil.getTime() <= this.now().getTime()
  }

  private bridge(): BridgeClient {
    if (!this.client) throw new BridgeError('bridge_unavailable', 'WhatsApp bridge not connected')

    return this.client
  }

  private async link(): Promise<void> {
    if (this.stopped) return
    const client = new BridgeClient({
      dial: this.deps.dial,
      token: this.deps.token,
      vault: this.deps.vault,
    })

    client.on('account.qr', (event) => void this.onQr(event))
    client.on('account.state', (event) => void this.onState(event).catch(() => {}))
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
    const done = await this.resume(client).catch(() => false)

    if (done) return
    this.log('whatsapp.resume_failed')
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

  /** After a (re)link, the bridge gets back every number that was linked or pairing. */
  private async resume(client: BridgeClient): Promise<boolean> {
    let done = true

    for (const number of await this.deps.numbers.live()) {
      try {
        if (number.state === 'pairing' && this.pairingExpired(number)) {
          await this.disconnect(number, false)
        } else await client.request('account.start', { account: number.botId })
      } catch {
        done = false
      }
    }

    return done
  }

  private async onQr({ account, qr }: BridgeEvents['account.qr']): Promise<void> {
    const number = await this.deps.numbers.get(account)

    if (number?.state !== 'pairing') return
    if (this.pairingExpired(number)) {
      await this.disconnect(number, false)

      return
    }
    this.feed.publish(account, { type: 'qr', qr })
  }

  /**
   * Every server copy gets every event, so each change is conditional on the state it moves from:
   * a late or repeated event never brings back a number that was turned off, and only the copy
   * whose change won deletes the session.
   */
  private async onState(event: BridgeEvents['account.state']): Promise<void> {
    const number = await this.deps.numbers.get(event.account)

    if (!number || number.state === 'off') return
    let next: WhatsappNumber | null = null

    if (event.state === 'open') {
      if (number.state === 'pairing' && this.pairingExpired(number)) {
        await this.disconnect(number, false)

        return
      }
      this.feed.forget(event.account)
      next = await this.deps.numbers.updateIf(
        event.account,
        ['pairing', 'connected', 'reconnecting'],
        {
          state: 'connected',
          maskedNumber: maskNumber(event.me) ?? number.maskedNumber,
          pairedAt: number.pairedAt ?? this.now(),
          pairingUntil: null,
        },
      )
    } else if (event.state === 'connecting' || event.state === 'closed') {
      // A drop, or a replacement by another connection (440): the session stays, the bridge or
      // the sweep opens it again.
      next = await this.deps.numbers.updateIf(event.account, ['connected'], {
        state: 'reconnecting',
      })
    } else if (event.state === 'logged-out') {
      next = await this.deps.numbers.updateIf(event.account, ['connected', 'reconnecting'], {
        state: 'needs-reconnect',
        pairingUntil: null,
      })
      if (next) await this.deps.vault.clear(event.account)
    }
    if (next) {
      this.feed.publish(event.account, {
        type: 'state',
        state: next.state,
        maskedNumber: next.maskedNumber,
      })
    }
  }

  private log(event: string, fields?: Record<string, unknown>): void {
    this.deps.log?.(event, fields)
  }
}
