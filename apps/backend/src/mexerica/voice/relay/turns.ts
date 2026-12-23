import { SAID_WORDS, named, repeats, titleStart, wordsOf } from './heard-words'
import { RELAY_RATE } from './protocol'

/**
 * The call's ledger of who said what and when, on the server's own clock: each utterance of the
 * person, when the operator spoke, when data went in, and whether the card was announced. Only the
 * provider's input transcript is the person; nothing else ever becomes their words. A word's time
 * is when its audio reached the server, found from the provider's offsets into the audio sent; the
 * app's `played` comes on the same socket, so a word that started before it was heard before.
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
/**
 * Words without a time that arrive this soon after the operator stopped may be its own voice,
 * transcribed late: they count as said over it.
 */
export const ECHO_MARGIN_MS = 2_500
/** PCM16 mono at 24 kHz: bytes of microphone audio per ms. */
const BYTES_PER_MS = (RELAY_RATE * 2) / 1_000
/** The audio sent in the last minute or so is enough to place a word. */
const MARKS_MAX = 3_000

export type Utterance = {
  text: string
  /** When its first audio reached the server; NaN when the provider gave no offsets. */
  startedAt: number
  endedAt: number
  /** Every piece had a start and an end the server could place, and nothing followed it. */
  endProven: boolean
  /** Some of it came while the operator was talking: maybe the speaker's own echo. */
  overlapped: boolean
  /** Said over the operator, in words the operator itself said: its voice heard again. */
  echo: boolean
  /** Its last piece came while the operator was talking. */
  over: boolean
  /** Counts every utterance; a task answers only the latest. */
  revision: number
}

type Announcing = {
  cardId: string
  eventId: string
  appended: boolean
  spoke: boolean
  lastSeq: number
  /** How the card's title starts, from the server, word by word: the voice must say it. */
  title: string[]
  /** The operator's transcript since the provider took the note. */
  words: string
}

export class TurnLedger {
  private pieces: string[] = []
  private startedAt = Number.NaN
  private timed = true
  private overlapped = false
  private over = false
  private said: string[] = []
  private sentMs = 0
  private marks: { endMs: number; at: number }[] = []
  /** When the operator's audio was playing at the app: from its first frame to its `played`. */
  private talks: { from: number; to: number }[] = []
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

  /** Microphone audio the server passed to the provider, in order. */
  sent(bytes: number) {
    this.sentMs += bytes / BYTES_PER_MS
    this.marks.push({ endMs: this.sentMs, at: this.clock.now() })
    if (this.marks.length > MARKS_MAX) this.marks.shift()
  }

  /** When the audio at this offset reached the server, or NaN when it cannot be placed. */
  private placed(offsetMs: number | undefined) {
    const first = this.marks[0]

    if (offsetMs === undefined || !first || offsetMs < first.endMs - 1_000) return Number.NaN

    return this.marks.find((mark) => mark.endMs > offsetMs)?.at ?? Number.NaN
  }

  /** A piece of the person's input transcript, with the provider's offsets when it gives them. */
  heard(text: string, startMs?: number, endMs?: number) {
    const now = this.clock.now()

    if (!text.trim()) return
    const from = this.placed(startMs)
    const to = this.placed(endMs)
    const timed = Number.isFinite(from) && Number.isFinite(to) && to >= from

    if (this.pieces.length === 0) {
      this.startedAt = from
      this.timed = true
      this.overlapped = false
      this.revision++
    }
    this.timed &&= timed
    this.pieces.push(text)
    if (this.operatorTalking(now) || (timed ? this.overTalk(from, to) : this.justTalked(now)))
      this.overlapped = true
    this.over = this.operatorTalking(now)
    if (this.announcing && this.announcing.spoke) this.forget()
    this.cancelSettle?.()
    const proven = this.timed

    this.cancelSettle = this.clock.after(proven ? SETTLE_MS : SETTLE_MAX_MS, () => {
      this.settle(proven)
    })
  }

  /** A piece of the operator's output transcript: what it actually said. */
  spokeWords(text: string) {
    this.said = [...this.said, ...wordsOf(text)].slice(-SAID_WORDS)
    if (!this.announcing?.appended) return
    this.announcing.words += text
    this.check()
  }

  /**
   * The provider sent operator audio, numbered `seq` to the app. A number that did not move is
   * audio the app never got: what it heard is not the announcement, so the card is not announced.
   */
  spoke(seq: number) {
    const last = this.talks.at(-1)

    if (seq <= this.seq) this.forget()
    if (!last || last.to !== Infinity)
      this.talks = [...this.talks.slice(-20), { from: this.clock.now(), to: Infinity }]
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
    const last = this.talks.at(-1)

    if (last && last.to === Infinity && this.playedSeq >= this.seq) last.to = this.clock.now()
    this.check()
  }

  /** The server told the voice model data that is not the person's words. */
  told() {
    this.dataAt = this.clock.now()
  }

  /** The server sent the card's announcement with this event id. */
  announce(cardId: string, eventId: string, title: string) {
    this.announced = undefined
    this.announcing = {
      cardId,
      eventId,
      appended: false,
      spoke: false,
      lastSeq: 0,
      title: titleStart(title),
      words: '',
    }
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

  /**
   * The provider session was lost: the next one's word times start from zero, and no card counts as
   * announced. Answers whether the person was cut in the middle of saying something.
   */
  restart() {
    const cut = this.pieces.length > 0

    this.reset()
    this.sentMs = 0
    this.marks = []

    return cut
  }

  /** Whether the operator said anything back to this utterance. */
  answered(utterance: Utterance) {
    return this.operatorAudioAt > utterance.endedAt - SETTLE_MAX_MS
  }

  private overTalk(from: number, to: number) {
    return this.talks.some((talk) => from <= talk.to && to >= talk.from)
  }

  /** The person's own finished words, not over the operator, with no data told since they began. */
  ownWords(utterance: Utterance) {
    return utterance.endProven && !utterance.overlapped && this.dataAt < utterance.startedAt
  }

  /** The person's own words, begun after `after`, with no data told since `after` either. */
  firsthand(utterance: Utterance, after: number) {
    return this.ownWords(utterance) && utterance.startedAt > after && this.dataAt < after
  }

  /** Whether the operator is talking now, until the app played its last audio. */
  talking() {
    return this.operatorTalking(this.clock.now())
  }

  /** Whether the operator's voice ended, at the app or on its way there, within the echo margin. */
  private justTalked(now: number) {
    const ended = this.talks.at(-1)?.to ?? -Infinity

    return now - Math.max(this.operatorAudioAt, ended === Infinity ? now : ended) < ECHO_MARGIN_MS
  }

  private operatorTalking(now: number) {
    return now - this.operatorAudioAt < SPEECH_GAP_MS || this.playedSeq < this.seq
  }

  private check() {
    const a = this.announcing
    const now = this.clock.now()

    if (!a?.spoke || this.playedSeq < a.lastSeq || this.seq !== a.lastSeq) return
    if (now - this.operatorAudioAt < SPEECH_GAP_MS) return
    const words = wordsOf(a.words)

    if (!named(words, a.title)) return
    this.announced = { cardId: a.cardId, at: this.talks.at(-1)?.to ?? now }
    this.announcing = undefined
  }

  private settle(endProven: boolean) {
    const utterance: Utterance = {
      text: this.pieces.join('').trim(),
      startedAt: this.startedAt,
      endedAt: this.clock.now(),
      endProven,
      overlapped: this.overlapped,
      echo: this.overlapped && repeats(wordsOf(this.pieces.join('')), this.said),
      over: this.over,
      revision: this.revision,
    }

    this.pieces = []
    this.cancelSettle = undefined
    if (utterance.text) this.settled(utterance)
  }
}
