/**
 * The call's ledger of who said what and when, on the server's own clock: each utterance of the
 * person, when the operator spoke, when data went in, and whether the card was announced. Only the
 * provider's input transcript is the person; nothing else ever becomes their words.
 */

export type Clock = { now: () => number; after: (ms: number, run: () => void) => () => void }

export const systemClock: Clock = {
  now: Date.now,
  after: (ms, run) => {
    const timer = setTimeout(run, ms)

    return () => clearTimeout(timer)
  },
}

/** Quiet after a piece with an end time; without one, the most the server waits. */
export const SETTLE_MS = 600
export const SETTLE_MAX_MS = 2_000
/** No new operator audio for this long means the operator stopped talking. */
export const SPEECH_GAP_MS = 800

export type Utterance = {
  text: string
  startedAt: number
  endedAt: number
  /** The provider gave the last piece an end time and nothing followed it. */
  endProven: boolean
  /** Some of it came while the operator was talking: maybe the speaker's own echo. */
  overlapped: boolean
  /** Counts every utterance; a task answers only the latest. */
  revision: number
}

type Announcing = {
  cardId: string
  eventId: string
  appended: boolean
  spoke: boolean
  lastSeq: number
}

export class TurnLedger {
  private pieces: string[] = []
  private startedAt = 0
  private overlapped = false
  private cancelSettle: (() => void) | undefined
  private operatorAudioAt = -Infinity
  private seq = 0
  private playedSeq = 0
  private announcing: Announcing | undefined
  private announced: { cardId: string; at: number } | undefined
  /** The last time anything that is not the person's own words went to the voice model. */
  dataAt = -Infinity
  revision = 0

  constructor(
    private readonly clock: Clock,
    private readonly settled: (utterance: Utterance) => void,
  ) {}

  /** A piece of the person's input transcript. */
  heard(text: string, endMs: number | undefined) {
    const now = this.clock.now()

    if (!text.trim()) return
    if (this.pieces.length === 0) {
      this.startedAt = now
      this.overlapped = false
      this.revision++
    }
    this.pieces.push(text)
    if (this.operatorTalking(now)) this.overlapped = true
    if (this.announcing && this.announcing.spoke) this.forget()
    this.cancelSettle?.()
    const proven = endMs !== undefined

    this.cancelSettle = this.clock.after(proven ? SETTLE_MS : SETTLE_MAX_MS, () => {
      this.settle(proven)
    })
  }

  /** The provider sent operator audio, numbered `seq` to the app. */
  spoke(seq: number) {
    this.seq = seq
    this.operatorAudioAt = this.clock.now()
    if (this.announcing?.appended) {
      this.announcing.spoke = true
      this.announcing.lastSeq = seq
    }
  }

  /** The app played the operator's audio up to `seq`. */
  played(seq: number) {
    this.playedSeq = Math.max(this.playedSeq, seq)
    this.check()
  }

  /** The server told the voice model data that is not the person's words. */
  told() {
    this.dataAt = this.clock.now()
  }

  /** The server sent the card's announcement with this event id. */
  announce(cardId: string, eventId: string) {
    this.announced = undefined
    this.announcing = { cardId, eventId, appended: false, spoke: false, lastSeq: 0 }
  }

  /** The provider took a note; the announcement counts from here. */
  appended(eventId: string) {
    if (this.announcing?.eventId === eventId) this.announcing.appended = true
  }

  /** The card announced in full, and when its announcement ended, or nothing. */
  announcedCard(): { cardId: string; at: number } | undefined {
    this.check()

    return this.announced
  }

  /** Anything that breaks the order of things: the announcement no longer counts. */
  forget() {
    this.announcing = undefined
    this.announced = undefined
  }

  /** Interrupted or cut: the half-heard words are no one's. */
  reset() {
    this.cancelSettle?.()
    this.cancelSettle = undefined
    this.pieces = []
    this.forget()
  }

  private operatorTalking(now: number) {
    return now - this.operatorAudioAt < SPEECH_GAP_MS || this.playedSeq < this.seq
  }

  private check() {
    const a = this.announcing
    const now = this.clock.now()

    if (!a?.spoke || this.playedSeq < a.lastSeq || this.seq !== a.lastSeq) return
    if (now - this.operatorAudioAt < SPEECH_GAP_MS) return
    this.announced = { cardId: a.cardId, at: now }
    this.announcing = undefined
  }

  private settle(endProven: boolean) {
    const utterance: Utterance = {
      text: this.pieces.join('').trim(),
      startedAt: this.startedAt,
      endedAt: this.clock.now(),
      endProven,
      overlapped: this.overlapped,
      revision: this.revision,
    }

    this.pieces = []
    this.cancelSettle = undefined
    if (utterance.text) this.settled(utterance)
  }
}
