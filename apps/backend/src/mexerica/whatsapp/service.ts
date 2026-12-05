import { BridgeClient, BridgeError } from './bridge-client'
import { maskNumber } from './settings'

import type { BridgeDial, BridgeEvents } from './bridge-client'
import type { NumberStore, WhatsappNumber } from './numbers'
import type { SessionVault } from './session-vault'

export const PAIRING_WINDOW_MS = 5 * 60_000
const SWEEP_MS = 10 * 60_000
const MAX_RETRY_MS = 60_000

export type PairingEvent =
  | { type: 'qr'; qr: string }
  | { type: 'state'; state: WhatsappNumber['state']; maskedNumber: string | null }

export type ServiceDeps = {
  dial: BridgeDial
  token: string
  vault: SessionVault
  numbers: NumberStore
  /** Whether the bot still exists and its owner is still in the team. */
  botAlive(number: WhatsappNumber): Promise<boolean>
  now?: () => Date
  log?: (event: string, fields?: Record<string, unknown>) => void
}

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
  private readonly listeners = new Map<string, Set<(event: PairingEvent) => void>>()
  private readonly lastQr = new Map<string, { qr: string; at: number }>()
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
    this.lastQr.delete(number.botId)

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
   * Unlinks the device when the socket is open, otherwise drops the socket; either way the sealed
   * session is deleted here, so nothing of the number stays. `unlinked` says whether WhatsApp was
   * told.
   */
  async disconnect(number: WhatsappNumber, wipe: boolean): Promise<{ unlinked: boolean }> {
    let unlinked = false

    if (number.state === 'connected' && this.client) {
      unlinked = await this.client
        .request('account.logout', { account: number.botId })
        .then(() => true)
        .catch(() => false)
    }
    if (!unlinked) {
      await this.client?.request('account.stop', { account: number.botId }).catch(() => {})
    }
    await this.deps.vault.clear(number.botId)
    this.lastQr.delete(number.botId)
    if (wipe) await this.deps.numbers.remove(number.botId)
    else {
      await this.deps.numbers.update(number.botId, {
        state: 'off',
        maskedNumber: null,
        pairedAt: null,
        pairingUntil: null,
      })
    }
    this.publish(number.botId, { type: 'state', state: 'off', maskedNumber: null })

    return { unlinked }
  }

  /** Live pairing events for one bot; the last QR (under a minute old) is replayed first. */
  subscribe(botId: string, listener: (event: PairingEvent) => void): () => void {
    const set = this.listeners.get(botId) ?? new Set()

    set.add(listener)
    this.listeners.set(botId, set)
    const last = this.lastQr.get(botId)

    if (last && Date.now() - last.at < 60_000) listener({ type: 'qr', qr: last.qr })

    return () => {
      set.delete(listener)
      if (!set.size) this.listeners.delete(botId)
    }
  }

  /** Closes expired pairing windows and removes numbers of deleted bots or departed owners. */
  async sweep(): Promise<void> {
    for await (const number of this.deps.numbers.all()) {
      if (!(await this.deps.botAlive(number))) {
        await this.disconnect(number, true)
        this.log('whatsapp.number_removed_with_bot')
        continue
      }
      if (number.state === 'pairing' && this.pairingExpired(number)) {
        await this.disconnect(number, false)
      }
    }
  }

  private pairingExpired(number: WhatsappNumber): boolean {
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
    await this.resume(client).catch(() => {
      this.log('whatsapp.resume_failed')
    })
  }

  private retry(): void {
    if (this.stopped) return
    this.attempts++
    const delay = Math.min(MAX_RETRY_MS, 1000 * 2 ** Math.min(this.attempts - 1, 6))

    this.retryTimer = setTimeout(() => void this.link(), delay)
  }

  /** After a (re)link, the bridge gets back every number that was linked or pairing. */
  private async resume(client: BridgeClient): Promise<void> {
    for (const number of await this.deps.numbers.live()) {
      if (number.state === 'pairing' && this.pairingExpired(number)) {
        await this.disconnect(number, false)
        continue
      }
      await client.request('account.start', { account: number.botId }).catch(() => {})
    }
  }

  private async onQr({ account, qr }: BridgeEvents['account.qr']): Promise<void> {
    const number = await this.deps.numbers.get(account)

    if (number?.state !== 'pairing') return
    if (this.pairingExpired(number)) {
      await this.disconnect(number, false)

      return
    }
    this.lastQr.set(account, { qr, at: Date.now() })
    this.publish(account, { type: 'qr', qr })
  }

  private async onState(event: BridgeEvents['account.state']): Promise<void> {
    const number = await this.deps.numbers.get(event.account)

    if (!number || number.state === 'off') return
    let next: WhatsappNumber | null = null

    if (event.state === 'open') {
      this.lastQr.delete(event.account)
      next = await this.deps.numbers.update(event.account, {
        state: 'connected',
        maskedNumber: maskNumber(event.me) ?? number.maskedNumber,
        pairedAt: number.pairedAt ?? this.now(),
        pairingUntil: null,
      })
    } else if (event.state === 'connecting' && number.state === 'connected') {
      next = await this.deps.numbers.update(event.account, { state: 'reconnecting' })
    } else if (event.state === 'logged-out' || event.state === 'closed') {
      if (number.state === 'pairing') return
      await this.deps.vault.clear(event.account)
      next = await this.deps.numbers.update(event.account, {
        state: 'needs-reconnect',
        pairingUntil: null,
      })
    }
    if (next) {
      this.publish(event.account, {
        type: 'state',
        state: next.state,
        maskedNumber: next.maskedNumber,
      })
    }
  }

  private publish(botId: string, event: PairingEvent): void {
    for (const listener of this.listeners.get(botId) ?? []) listener(event)
  }

  private log(event: string, fields?: Record<string, unknown>): void {
    this.deps.log?.(event, fields)
  }
}
