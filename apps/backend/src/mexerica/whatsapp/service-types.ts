import type { BridgeDial } from './bridge-client'
import type { NumberStore, WhatsappNumber } from './numbers'
import type { SessionVault } from './session-vault'

export const PAIRING_WINDOW_MS = 5 * 60_000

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

/** Live pairing events by bot. A new listener first gets the last QR if under a minute old. */
export class PairingFeed {
  private readonly listeners = new Map<string, Set<(event: PairingEvent) => void>>()
  private readonly lastQr = new Map<string, { qr: string; at: number }>()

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

  publish(botId: string, event: PairingEvent): void {
    if (event.type === 'qr') this.lastQr.set(botId, { qr: event.qr, at: Date.now() })
    for (const listener of this.listeners.get(botId) ?? []) listener(event)
  }

  forget(botId: string): void {
    this.lastQr.delete(botId)
  }
}
