import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { RELAY_RATE } from './protocol'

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
  /** The original project and its label, resolved on the server. A moved Bot needs a new call. */
  projectId?: string
  destination?: string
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
  /** The app shows what waits: what waited before the call is asked too, and buttons answer it. */
  cards?: true
  /** The app may open what waits in another conversation while the call goes on (other-waits.ts). */
  opens?: true
  /** Show this call's speech on this device while the socket is open. */
  transcripts?: true
  /** The app is an iPhone that can start automations by place, and creates the ones asked for. */
  places?: true
  /** A call from the car: an approval takes a tap (car.ts). */
  car?: true
  /** Who the voice speaks as, looked up since the call was asked for. */
  who?: Promise<string[]>
}

type Place = CallTicket & { connected: boolean; expiresAt: number; free?: () => void }

export type RelayLimits = { maxCalls: number; maxCallsPerPerson: number }

/**
 * The calls of this process: at most `maxCalls` in all and `maxCallsPerPerson` per person, counting
 * calls asked for and not yet connected until their ticket lapses. `hold` tells the other servers of
 * a call connected here until the function it returns runs.
 */
export class RelaySlots {
  private readonly places = new Map<string, Place>()

  constructor(
    private readonly limits: () => RelayLimits,
    private readonly now: () => number = Date.now,
    private readonly hold?: (userId: string, id: string) => () => void,
  ) {}

  /** Keeps a place for a new call, or refuses: the server is full or the person is already on one. */
  open(call: Omit<CallTicket, 'id'>, id: string = randomUUID()): CallTicket {
    this.sweep()
    const { maxCalls, maxCallsPerPerson } = this.limits()
    const mine = [...this.places.values()].filter((place) => place.userId === call.userId)

    if (mine.length >= maxCallsPerPerson)
      throw new AppError(409, 'voice_call_active', 'A live call is already open for this person')
    if (this.places.size >= maxCalls)
      throw new AppError(503, 'voice_relay_busy', 'The server has no room for another call')
    const ticket = { ...call, id }

    this.places.set(ticket.id, { ...ticket, connected: false, expiresAt: this.now() + TICKET_MS })

    return ticket
  }

  /** The ticket, once, unexpired and only for the person who asked for it; the place stays taken. */
  take(id: string, userId: string): CallTicket | undefined {
    this.sweep()
    const place = this.places.get(id)

    if (!place || place.connected || place.userId !== userId) return undefined
    place.connected = true
    const { connected: _connected, expiresAt: _expiresAt, free: _free, ...ticket } = place

    place.free = this.hold?.(userId, id)

    return ticket
  }

  /** Keeps what the call will need, on its way while the app connects. */
  prepare(id: string, who: Promise<string[]>) {
    const place = this.places.get(id)

    if (place) place.who = who
  }

  /** This person's calls asked for here and not connected here yet. */
  waiting(userId: string) {
    return [...this.places.values()]
      .filter((place) => place.userId === userId && !place.connected)
      .map((place) => place.id)
  }

  release(id: string) {
    this.places.get(id)?.free?.()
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

/** An app may send up to 1.5x real time; the excess is dropped, with 1 s of slack. */
const IN_RATE = RELAY_RATE * 2 * 1.5
/** Audio frames an app may send a second: 1.5x real time in 20 ms frames, the smallest in use. */
const IN_FRAMES = 75

/** How much microphone audio an app may send. */
export class MicRate {
  private bytes = IN_RATE
  private frames = IN_FRAMES

  constructor(private refilled: number) {}

  refill(now: number) {
    const seconds = (now - this.refilled) / 1000

    this.bytes = Math.min(IN_RATE, this.bytes + seconds * IN_RATE)
    this.frames = Math.min(IN_FRAMES, this.frames + seconds * IN_FRAMES)
    this.refilled = now
  }

  /** Whether this frame fits. */
  take(bytes: number) {
    if (this.bytes < bytes || this.frames < 1) return false
    this.bytes -= bytes
    this.frames -= 1

    return true
  }
}

const PER_SECOND: Partial<Record<AppMessage['type'], number>> = {
  mute: 5,
  pace: 2,
  answer: 2,
  waiting: 2,
  place: 2,
  place_created: 2,
  played: 10,
}
/**
 * Played reports a network held back may arrive together, and a person may tap a pace again and
 * again: past the limit they are dropped, and only past this many in a second do they end the call.
 */
const DROPPED_PER_SECOND: Partial<Record<AppMessage['type'], number>> = {
  pace: 10,
  answer: 10,
  waiting: 10,
  place: 10,
  place_created: 10,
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
