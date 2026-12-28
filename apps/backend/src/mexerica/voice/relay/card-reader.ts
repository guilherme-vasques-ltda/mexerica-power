import { onlyByTap } from './car'
import { SPEECH_GAP_MS } from './turns'
import { SAID, askNote, askParts, screenNote } from './words'

import type { Ask } from './ask'
import type { CarCall } from './car'
import type { Clock } from './clock'
import type { Part } from './reading'
import type { CardState } from './protocol'
import type { Redacted } from './redact'
import type { TurnLedger } from './turns'

/**
 * Reads the person what waits on them, one thing at a time and whole, in parts when it is long
 * (reading.ts): the next part once the voice read the last one, and the same one again when it left
 * some of it out or was talked over.
 */

/**
 * `at` is the part being read, or the last one once all of it was. `heard` is all of it read out,
 * whatever came after, and `answering` an answer to it on its way.
 */
export type Card = {
  id: string
  ask: Ask
  parts: Part[]
  at: number
  tries: number
  heard?: true
  answering?: true
}

/** A part the voice keeps leaving words out of is read this many times, then once more if they answer. */
const READ_TRIES = 3

/** A button's yes looks this often, and this long, for the end of what the person is saying. */
const HEARING_MS = 100
const HEARING_MAX_MS = 15_000

type Reads = {
  clock: Clock
  ledger: TurnLedger
  /** Tells the voice model something, told again if its session is lost before it is said. */
  say: (text: Redacted) => void
  /** Has it read a card, and gives the note's event id; never told again from an old note. */
  ask: (text: Redacted) => string | undefined
  /** A card is being asked, by the id voice knows it by. */
  shown: (id: string, canAllowByVoice: boolean) => void
  /** What became of it, for an app that shows what waits. */
  state?: (id: string, state: CardState) => void
  /** The call is over, or what was just said is being understood: nothing is read over it. */
  busy: () => boolean
  car: () => CarCall | undefined
}

export class CardReader {
  /** What is being asked now. */
  card: Card | undefined
  private count = 0
  /** Each look that may read a card: only the latest one does. */
  private round = 0
  /** The key of what waits first, asked or not. */
  private waiting = ''
  /** Waits only the screen can take: each is told once. */
  private readonly told = new Set<string>()
  private turnPage: (() => void) | undefined

  constructor(private readonly reads: Reads) {}

  close() {
    this.turnPage?.()
  }

  /** The session that was reading is gone: the next look reads what waits from its first part. */
  lost() {
    this.turnPage?.()
    this.round++
    this.waiting = ''
    this.answered()
  }

  /** What waits is read from another conversation now, or from the call's own again. */
  turned(open: boolean) {
    if (!open && this.card) this.reads.say(SAID.left)
    this.lost()
  }

  /** Whether anything that can be answered aloud waits. */
  waits() {
    return this.waiting !== ''
  }

  /** Whether something is being said or understood, or the call is over. */
  hearing() {
    return this.reads.busy() || this.reads.ledger.listening()
  }

  /** Once that is not so; false when it goes on for too long. */
  async heard() {
    const { clock } = this.reads
    const until = clock.now() + HEARING_MAX_MS

    while (this.hearing() && clock.now() < until)
      await new Promise<void>((resolve) => {
        clock.after(HEARING_MS, resolve)
      })

    return !this.hearing()
  }

  /** The app played some of it: the next part follows once the voice stops. */
  played() {
    if (!this.card) return
    this.turnPage?.()
    this.turnPage = this.reads.clock.after(SPEECH_GAP_MS, () => this.readOn())
  }

  answered() {
    this.card = undefined
    this.reads.ledger.forget()
  }

  /** Reads the first thing that waits; one for the screen only is told once, and holds none back. */
  async watch(asks: Ask[], again = false) {
    const { ledger } = this.reads

    for (const ask of asks)
      if (ask.kind === 'screen' && !this.told.has(ask.id)) {
        this.told.add(ask.id)
        ledger.told()
        this.reads.state?.(`screen-${String(this.told.size)}`, 'screen')
        this.reads.say(await screenNote(ask))
      }
    const ask = asks.find(({ kind }) => kind !== 'screen')
    const key = ask?.key ?? ''

    if (key === this.waiting && !again) return
    // Read again, it goes on from the part that was not heard.
    const { at, tries } = (key === this.waiting && this.card) || { at: 0, tries: 0 }

    if (ask && tries > READ_TRIES) {
      ledger.told()
      if (this.card) this.reads.state?.(this.card.id, 'screen')
      this.reads.say(await screenNote({ ...ask, unread: true }))

      return
    }
    const round = ++this.round
    const { card } = this

    if (card && !card.answering && key !== card.ask.key) this.reads.state?.(card.id, 'gone')

    this.waiting = key
    this.answered()
    if (!ask) return
    const parts = await askParts(ask)

    if (round !== this.round) return
    const id = `${ask.kind === 'open' ? 'question' : 'card'}-${String(++this.count)}`

    this.card = { id, ask, parts, at, tries: again ? Math.max(tries, 1) : 0 }
    this.reads.shown(id, !onlyByTap(ask, this.reads.car()))
    this.read(this.card)
  }

  private read(card: Card) {
    const { ledger, ask, car } = this.reads

    ledger.told()
    const eventId = ask(askNote(card, card.tries > 0, car()))

    card.tries++
    if (eventId) ledger.announce(card.id, eventId, card.parts[card.at]?.judged ?? '')
  }

  /** The next part once the last one was read out, or the same one when some of it was not. */
  readOn() {
    const { card } = this
    const { busy, ledger } = this.reads

    if (this.readWhole()) this.hear()
    if (
      !card ||
      card.answering ||
      busy() ||
      ledger.reading() ||
      ledger.listening() ||
      ledger.talking()
    )
      return
    if (!ledger.announcedCard()) {
      if (card.tries < READ_TRIES) this.read(card)
    } else if (card.at < card.parts.length - 1) {
      card.at++
      card.tries = 0
      this.read(card)
    }
  }

  /** All of it was read out: told to the app once, and a button's yes counts from here. */
  private hear() {
    if (!this.card || this.card.heard) return
    this.card.heard = true
    this.reads.state?.(this.card.id, 'read')
  }

  /** When the voice finished reading all of the card, or nothing before that. */
  readWhole() {
    const read = this.reads.ledger.announcedCard()

    return this.card && this.card.at === this.card.parts.length - 1 ? read : undefined
  }
}
