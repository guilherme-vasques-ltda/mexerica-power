import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import type { VoiceProvider } from '../capabilities'
import type { Delivery } from '../voice-tuning'
import type { AppMessage } from './protocol'

/** A call asked for and not yet connected keeps its place this long, once, for its person only. */
export const TICKET_MS = 30_000

/** What a call was opened with; never the key, read again when the socket opens. */
export type CallTicket = {
  id: string
  userId: string
  sessionId: string
  /** The team the conversation was checked in, checked again when the socket opens. */
  teamId?: string
  provider: VoiceProvider
  model: string
  voice: string
  language: string
  /** Silence before the call ends, already within the server's ceiling. */
  silenceSeconds: number
  /** A Gemini call the person let reach their Bot, checked when it was asked for. */
  bot?: true
  botSettingsRevision?: string
  delivery?: Delivery
}

type Place = CallTicket & { connected: boolean; expiresAt: number }

export type RelayLimits = { maxCalls: number; maxCallsPerPerson: number }

/**
 * The calls of this process: at most `maxCalls` in all and `maxCallsPerPerson` per person, counting
 * calls asked for and not yet connected until their ticket lapses. In memory: one process, one map.
 */
export class RelaySlots {
  private readonly places = new Map<string, Place>()

  constructor(
    private readonly limits: () => RelayLimits,
    private readonly now: () => number = Date.now,
  ) {}

  /** Keeps a place for a new call, or refuses: the server is full or the person is already on one. */
  open(call: Omit<CallTicket, 'id'>): CallTicket {
    this.sweep()
    const { maxCalls, maxCallsPerPerson } = this.limits()
    const mine = [...this.places.values()].filter((place) => place.userId === call.userId)

    if (mine.length >= maxCallsPerPerson)
      throw new AppError(409, 'voice_call_active', 'A live call is already open for this person')
    if (this.places.size >= maxCalls)
      throw new AppError(503, 'voice_relay_busy', 'The server has no room for another call')
    const ticket = { ...call, id: randomUUID() }

    this.places.set(ticket.id, { ...ticket, connected: false, expiresAt: this.now() + TICKET_MS })

    return ticket
  }

  /** The ticket, once, unexpired and only for the person who asked for it; the place stays taken. */
  take(id: string, userId: string): CallTicket | undefined {
    this.sweep()
    const place = this.places.get(id)

    if (!place || place.connected || place.userId !== userId) return undefined
    place.connected = true
    const { connected: _connected, expiresAt: _expiresAt, ...ticket } = place

    return ticket
  }

  release(id: string) {
    this.places.delete(id)
  }

  get size() {
    this.sweep()

    return this.places.size
  }

  private sweep() {
    const now = this.now()

    for (const [id, place] of this.places) {
      if (!place.connected && place.expiresAt <= now) this.places.delete(id)
    }
  }
}

const PER_SECOND: Partial<Record<AppMessage['type'], number>> = {
  mute: 5,
  pace: 2,
  played: 10,
}
/**
 * Played reports a network held back may arrive together, and a person may tap a pace again and
 * again: past the limit they are dropped, and only past this many in a second do they end the call.
 */
const DROPPED_PER_SECOND: Partial<Record<AppMessage['type'], number>> = {
  pace: 10,
  played: 50,
}

/** How many of each control message an app may send in any second, and what happens past it. */
export class MessageRate {
  private readonly sent = new Map<string, number[]>()

  judge(type: AppMessage['type'], now: number): 'take' | 'drop' | 'end' {
    const limit = PER_SECOND[type]

    if (limit === undefined) return 'take'
    const times = (this.sent.get(type) ?? []).filter((at) => now - at < 1000)

    times.push(now)
    this.sent.set(type, times)
    if (times.length <= limit) return 'take'

    return times.length <= (DROPPED_PER_SECOND[type] ?? limit) ? 'drop' : 'end'
  }
}
