import { NUMBER_STATES } from './numbers'
import { retireSession, vaultBot } from './session-vault'
import { maskNumber } from './settings'

import type { BridgeClient, BridgeDial, BridgeEvents } from './bridge-client'
import type { Inbox } from './inbox'
import type { NumberStore, WhatsappNumber } from './numbers'
import type { SessionVault } from './session-vault'
import type { Suspension } from './suspension'

export const PAIRING_WINDOW_MS = 5 * 60_000

export type PairingEvent =
  | { type: 'qr'; generation: number; qr: string }
  | {
      type: 'state'
      generation: number
      state: WhatsappNumber['state']
      maskedNumber: string | null
    }

export type ServiceDeps = {
  dial: BridgeDial
  token: string
  vault: SessionVault
  numbers: NumberStore
  /** The bot's inbox; without it, received messages are dropped. */
  inbox?: Pick<Inbox, 'receive' | 'wipe' | 'expire' | 'cleanRetired'>
  /** Whether the bot still exists and its owner is still in the team. */
  botAlive(number: WhatsappNumber): Promise<boolean>
  now?: () => Date
  log?: (event: string, fields?: Record<string, unknown>) => void
  /** Keeps group messages for the owner to read even when the bot may not answer groups. */
  keepGroups?: boolean
  /** Queues a stored audio or video to be transcribed when its owner turned that on. */
  transcribe?: (number: WhatsappNumber, event: BridgeEvents['message.received']) => Promise<void>
  /** Saves a stored audio or video in the bot's own storage, when that is on. */
  store?: (number: WhatsappNumber, event: BridgeEvents['message.received']) => Promise<void>
  /** True while the plugin platform has a number switched off: it is not reopened, nor fed. */
  suspended?: Suspension
  /** Hears each number's socket state, with the bridge that sent it; it never throws. */
  onAccountState?: (
    bridge: Pick<BridgeClient, 'request' | 'features'>,
    event: BridgeEvents['account.state'],
  ) => void
}

/**
 * Live pairing events by bot, each for one generation: a listener only hears the attempt it
 * subscribed to, and first gets that attempt's last QR if under a minute old.
 */
export class PairingFeed {
  private readonly listeners = new Map<string, Set<(event: PairingEvent) => void>>()
  private readonly lastQr = new Map<string, { generation: number; qr: string; at: number }>()

  subscribe(botId: string, generation: number, deliver: (event: PairingEvent) => void): () => void {
    const set = this.listeners.get(botId) ?? new Set()
    const listener = (event: PairingEvent) => {
      if (event.generation === generation) deliver(event)
    }

    set.add(listener)
    this.listeners.set(botId, set)
    const last = this.lastQr.get(botId)

    if (last?.generation === generation && Date.now() - last.at < 60_000) {
      deliver({ type: 'qr', generation, qr: last.qr })
    }

    return () => {
      set.delete(listener)
      if (!set.size) this.listeners.delete(botId)
    }
  }

  publish(botId: string, event: PairingEvent): void {
    if (event.type === 'qr') {
      this.lastQr.set(botId, { generation: event.generation, qr: event.qr, at: Date.now() })
    }
    for (const listener of this.listeners.get(botId) ?? []) listener(event)
  }

  forget(botId: string): void {
    this.lastQr.delete(botId)
  }
}

/**
 * The record change for a bridge state event of the number's current generation, conditional on
 * the state it moves from; null when another server copy already applied it or it no longer
 * applies. A revocation deletes the session only on the copy whose change won.
 */
export async function applyBridgeState(
  deps: Pick<ServiceDeps, 'numbers' | 'vault'>,
  number: WhatsappNumber,
  event: BridgeEvents['account.state'],
  now: Date,
): Promise<WhatsappNumber | null> {
  const where = (states: WhatsappNumber['state'][]) => ({ states, generation: number.generation })

  if (event.state === 'open') {
    return deps.numbers.updateIf(number.botId, where(['pairing', 'connected', 'reconnecting']), {
      state: 'connected',
      maskedNumber: maskNumber(event.me) ?? number.maskedNumber,
      pairedAt: number.pairedAt ?? now,
      pairingUntil: null,
    })
  }
  // A drop, or a replacement by another connection (440): the session stays, the bridge or the
  // sweep opens it again.
  if (event.state === 'connecting' || event.state === 'closed') {
    return deps.numbers.updateIf(number.botId, where(['connected']), { state: 'reconnecting' })
  }
  const next = await deps.numbers.updateIf(number.botId, where(['connected', 'reconnecting']), {
    state: 'needs-reconnect',
    pairingUntil: null,
  })

  if (next) await retireOwnSession(deps, number.botId, number.generation)

  return next
}

/**
 * Retires the number of a gone bot or owner; false while it waits. A socket stopped without the
 * bridge waits for the bridge to confirm it; one that is off, or whose id the bridge refused,
 * needs no bridge.
 */
export async function leave(
  deps: Parameters<typeof turnOff>[0],
  number: WhatsappNumber,
  disconnect: () => Promise<unknown>,
): Promise<boolean> {
  const socketless = !vaultBot(number.botId)

  if (number.pendingStop != null && !socketless) return false
  if (socketless || number.state === 'off' || number.state === 'needs-reconnect') {
    await turnOff(deps, number, true)
  } else await disconnect()

  return true
}

/** Retires one attempt's session; a bot id the bridge refuses never had one, so its key is left. */
export async function retireOwnSession(
  deps: Pick<ServiceDeps, 'vault'>,
  botId: string,
  generation: number,
): Promise<void> {
  if (vaultBot(botId)) await retireSession(deps.vault, botId, generation)
}

/**
 * Deletes this generation's session and turns the number off on the next generation, or removes
 * it (`wipe`); a record already past this generation is left alone.
 */
export async function turnOff(
  deps: Pick<ServiceDeps, 'numbers' | 'vault' | 'inbox'>,
  number: WhatsappNumber,
  wipe: boolean,
  bridgeAway = false,
): Promise<void> {
  await retireOwnSession(deps, number.botId, number.generation)
  if (wipe) {
    // An interrupted pairing can leave an older attempt's rows; the record is kept until all go.
    for (let older = 0; older < number.generation; older++) {
      await retireOwnSession(deps, number.botId, older)
    }
    // The inbox is retired first, in one write; a bot linked again later starts a new one.
    await deps.inbox?.wipe(number.botId, number.generation)
    await deps.numbers.remove(number.botId, number.generation)

    return
  }
  await deps.numbers.updateIf(
    number.botId,
    { states: NUMBER_STATES, generation: number.generation },
    {
      state: 'off',
      maskedNumber: null,
      pairedAt: null,
      pairingUntil: null,
      generation: number.generation + 1,
      ...(bridgeAway ? { pendingStop: number.generation } : {}),
    },
  )
}

/** Stops the sockets of generations turned off while the bridge was away; false if one failed. */
export async function stopPending(
  numbers: NumberStore,
  client: Pick<BridgeClient, 'request'>,
): Promise<boolean> {
  let done = true

  for await (const number of numbers.all()) {
    if (number.pendingStop == null) continue
    const target = { account: number.botId, generation: number.pendingStop }

    try {
      await client.request('account.stop', target)
      await numbers.clearPendingStop(number.botId, target.generation)
    } catch {
      done = false
    }
  }

  return done
}

/** A session is read or written only for the number's current attempt, while it is not off. */
export const liveAttempt =
  (numbers: NumberStore) =>
  async (bot: string, generation: number): Promise<boolean> => {
    const number = await numbers.get(bot)

    return number?.generation === generation && number.state !== 'off'
  }
