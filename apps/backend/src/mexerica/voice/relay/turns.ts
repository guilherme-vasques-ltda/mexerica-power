import { SAID_WORDS, repeats, wordsOf } from './heard-words'
import { MicMarks } from './mic-marks'
import { readOut } from './reading'

import type { Clock } from './clock'
import type { Announcing } from './reading'

/**
 * The call's ledger of who said what and when, on the server's own clock: each utterance of the
 * person, when the operator spoke, when data went in, and whether the card was announced. Only the
 * provider's input transcript is the person; nothing else ever becomes their words. A word's time
 * is when its audio reached the server, found from the provider's offsets into the audio sent; the
 * app's `played` comes on the same socket, so a word that started before it was heard before.
 */

/** Quiet after a piece with an end time; without one, the most the server waits. */
export const SETTLE_MS = 600
const SETTLE_MAX_MS = 2_000

/** No new operator audio for this long means the operator stopped talking. */
export const SPEECH_GAP_MS = 800
/** The voice stopped this long ago without having read all of a card: it is read again. */
const MISSED_MS = 2_500
/** The voice never started on a card the provider was given. */
const UNSAID_MS = 12_000

/**
 * Words without a time that arrive this soon after the operator stopped may be its own voice,
 * transcribed late: they count as said over it.
 */
export const ECHO_MARGIN_MS = 2_500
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

export class TurnLedger {
  private pieces: string[] = []
  private startedAt = Number.NaN
  private timed = true
  private overlapped = false
  private over = false
  private said: string[] = []
  readonly mic: MicMarks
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
  ) {
    this.mic = new MicMarks(clock)
  }

  /** A piece of the person's input transcript, with the provider's offsets when it gives them. */
  heard(text: string, startMs?: number, endMs?: number) {
    const now = this.clock.now()

    if (!text.trim()) return
    const { from, to } = this.mic.placed(startMs, endMs)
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
    // An answer right after the last word comes before the gap that tells the voice stopped.
    this.check(from > this.operatorAudioAt)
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
  announce(cardId: string, eventId: string, judged: string) {
    this.announced = undefined
    this.announcing = {
      cardId,
      eventId,
      appended: false,
      spoke: false,
      lastSeq: 0,
      judged,
      at: this.clock.now(),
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
    this.mic.restart()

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

  /** The same where no word has a time: the words that came once the voice had stopped. */
  follows(utterance: Utterance, after: number, wordTimes?: false) {
    return wordTimes === false
      ? !utterance.over && utterance.endedAt - SETTLE_MAX_MS > after
      : this.firsthand(utterance, after)
  }

  /** When the voice finished the first thing it began to say after `after`, if it did. */
  saidSince(after: number) {
    return this.talks.find(({ from, to }) => from >= after && to !== Infinity)?.to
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

  /** Whether an announcement is still being read. */
  reading() {
    this.check()

    return this.announcing !== undefined
  }

  /** Whether words of the person came that are not a whole utterance yet. */
  listening() {
    return this.pieces.length > 0
  }

  private check(answered = false) {
    const a = this.announcing
    const now = this.clock.now()

    if (!a) return
    if (!a.spoke) {
      if (now - a.at > UNSAID_MS) this.forget()

      return
    }
    if (this.playedSeq < a.lastSeq || this.seq !== a.lastSeq) return
    const quiet = now - this.operatorAudioAt

    if (quiet < SPEECH_GAP_MS && !answered) return
    if (!readOut(a.words, a.judged)) {
      if (quiet > MISSED_MS) this.forget()

      return
    }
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
