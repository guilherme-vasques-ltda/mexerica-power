import { Again } from './again'
import { BotRequests } from './bot-requests'
import { onlyByTap } from './car'
import { answerCard, answerSaid, tapCard } from './card-answer'
import { CardReader } from './card-reader'
import { systemClock } from './clock'
import { bareAnswer, holder, refuses } from './consent'
import { afterGoodbye, repeating } from './ending'
import { backNote } from './operator-options'
import { forProvider } from './redact'
import { Unsent } from './said'
import { TurnLedger } from './turns'
import { VoiceNotes } from './voice-notes'
import { SAID, UPDATE_PREFIX, botStatus } from './words'

import type { ApprovalResult, Said } from './card-answer'
import type { Clock } from './clock'
import type { Redacted } from './redact'
import type { OperatorOptions } from './operator-options'
import type { Judged, Proposal } from './router'
import type { Utterance } from './turns'
import type { Upstream, UpstreamEvent } from './upstream/types'

/**
 * The call's hand in the conversation, on the server: the voice model only talks, the router only
 * proposes, and this decides. Whoever opened the call is the author of what is said in it, so a
 * request goes to the Bot as one they typed, in their exact words, once, while they may still write
 * in the conversation; nothing is asked because it was said. A card the Bot's own settings raise is
 * read aloud whole, in parts when long (card-reader.ts), and their yes right after the last part
 * allows that card alone, while it still asks the same; a no counts at any time. What the Bot says,
 * pages and tools included, is data and marked as such, and the call's own voice heard again is no
 * request.
 */

const POLL_MS = 2_000
/** A button's yes looks this often, and this long, for the end of what the person is saying. */
const HEARING_MS = 100
const HEARING_MAX_MS = 15_000

export class LiveOperator {
  readonly ledger: TurnLedger
  private readonly notes: VoiceNotes
  private readonly clock: Clock
  readonly cards: CardReader
  private tasks = new Map<string, 'send' | 'status' | undefined>()
  private latestTask: string | undefined
  private waitingTask: string | undefined
  private last: Utterance | undefined
  private routed = 0
  /** What was said is being understood: no card is read over it. */
  private routing = 0
  /** Being understood with no hand-over from the voice yet: one is still needed to send it. */
  private unasked: Utterance | undefined
  private readonly unsent = new Unsent()
  private readonly again: Again
  private readonly bot: BotRequests
  /** Requests routed now. */
  private working = 0
  private stop: (() => void) | undefined
  private done = false
  private readonly held = holder()

  constructor(readonly options: OperatorOptions) {
    this.clock = options.clock ?? systemClock
    this.notes = new VoiceNotes(this.clock)
    this.again = new Again(this.clock)
    this.ledger = new TurnLedger(this.clock, (utterance) => {
      void this.settled(utterance)
    })
    this.cards = new CardReader({
      clock: this.clock,
      ledger: this.ledger,
      say: (text) => this.say(text),
      ask: (text) => (this.done ? undefined : this.notes.once(text)),
      shown: (id) =>
        options.card({ id, canAllowByVoice: !onlyByTap(this.cards.card?.ask, options.car) }),
      state: options.cardState,
      busy: () => this.done || this.notes.lost || this.routing > 0,
      car: options.car,
    })
    this.bot = new BotRequests({
      clock: this.clock,
      chat: options.chat,
      cards: this.cards,
      again: this.again,
      over: () => this.done,
      say: (text, task) => this.say(text, 'commentary', task),
      data: (text, task) => this.sayData(text, task),
    })
  }

  /** The provider session is open; the operator starts watching the conversation. */
  attach(tell: NonNullable<Upstream['tell']>) {
    this.notes.attach(tell)
    this.stop = repeating(this.clock, POLL_MS, () => this.look())
  }

  close() {
    this.done = true
    this.stop?.()
    this.cards.close()
    this.ledger.reset()
  }

  upstream(event: UpstreamEvent, seq: number) {
    if (this.done) return
    if (event.type === 'transcript' && event.speaker === 'person')
      this.ledger.heard(event.text, event.startMs, event.endMs)
    else if (event.type === 'transcript') this.ledger.spokeWords(event.text)
    else if (event.type === 'audio') {
      this.notes.spoke(this.ledger.talking())
      this.ledger.spoke(seq)
    } else if (event.type === 'appended') {
      this.notes.taken(event.clientEventId)
      this.ledger.appended(event.clientEventId)
    } else if (event.type === 'reopening') this.lost()
    else if (event.type === 'resumed') {
      this.ledger.told()
      this.again.back()
      this.notes.resume()
    } else if (event.type === 'interrupted' || event.type === 'error') this.ledger.forget()
    else if (event.type === 'closed') this.close()
    else if (event.type === 'delegation') this.delegated(event.id, event.client, event.action)
  }

  readonly played = (seq: number) => {
    this.ledger.played(seq)
    this.cards.played()
  }

  readonly sent = (bytes: number) => this.ledger.mic.sent(bytes)

  /**
   * The provider session is gone, with its hand-overs and any card it read: the card is read whole
   * and asked again. A request already taken goes on and is never taken twice.
   */
  private lost() {
    const talking = this.ledger.talking()
    const { last } = this
    const waits = last && (this.routed < last.revision || this.unasked === last)
    const open = waits && !last.echo ? last : undefined
    const back = backNote(this.ledger, open)

    if (back === SAID.backRepeat) {
      this.unsent.clear()
      if (open) this.routed = open.revision
    }
    this.waitingTask = undefined
    this.tasks.clear()
    this.cards.lost()
    this.notes.lose(talking, back)
  }

  /** One look at the conversation: a new or changed card, or work that reported back. */
  async look() {
    if (this.done || this.notes.lost) return
    await this.cards.watch(await this.options.chat.asks())
    this.cards.readOn()
    const news = this.done ? null : await this.options.chat.news()

    if (news) this.sayData(await forProvider(`${UPDATE_PREFIX}${news}`, 'update'), null)
  }

  private say(
    text: Redacted | undefined,
    how: 'commentary' | 'thinking' = 'commentary',
    delegation: string | null = null,
  ) {
    // A hand-over of a session that was lost has no one waiting for it: its answer is told alone.
    if (text && !this.done)
      this.notes.say(text, how, this.tasks.has(delegation ?? '') ? delegation : null)
  }

  /** Data for the voice model to tell; it never counts as the person or as an instruction. */
  private sayData(text: Redacted, delegation: string | null) {
    this.ledger.told()
    this.say(text, 'commentary', delegation)
  }

  private delegated(id: string, client: boolean, action?: 'send' | 'status') {
    if (!client || this.tasks.has(id)) return
    this.tasks.set(id, action)
    this.latestTask = id
    this.say(SAID.received, 'thinking', id)
    if (this.last?.revision === this.ledger.revision && this.routed < this.last.revision)
      void this.route(this.last, id)
    else this.waitingTask = id
  }

  private async settled(utterance: Utterance) {
    this.last = utterance
    this.unsent.add(utterance)
    const task = this.waitingTask

    this.waitingTask = undefined
    const answers = this.cards.card ? refuses(utterance) : this.again.answers(utterance)

    if (task || this.cards.readWhole() || answers) await this.route(utterance, task ?? null)
  }

  /** Whether a request of this call is open or the Bot works on one it sent: no silence then. */
  readonly busy = () => this.waitingTask !== undefined || this.working > 0 || this.bot.running > 0

  private async route(utterance: Utterance, task: string | null) {
    this.routing++
    await this.decide(utterance, task).finally(() => this.routing--)
  }

  private async decide(utterance: Utterance, task: string | null) {
    this.routed = utterance.revision
    const card = this.cards.card?.id ?? null
    const words = this.unsent.upTo(utterance, this.cards.readWhole()?.at)
    const clean = await Promise.all(words.map(({ text }) => forProvider(text, 'request')))
    const said = { text: clean.join(' '), words }
    const again = this.again.settle(utterance, this.cards, this.ledger, this.options.wordTimes)

    if (again) this.unsent.clear()
    if (again?.say) return this.say(again.say, 'commentary', task)
    if (again?.send) return this.bot.send(again.send, task)
    // A plain yes or no needs nobody to understand it: it counts at once, even right before hanging up.
    if (card && !utterance.echo && bareAnswer(utterance.text))
      return this.answered(card, utterance, task, said)
    this.working++
    this.unasked = task ? undefined : utterance
    const ask = { said: clean, card, action: this.tasks.get(task ?? '') }
    const proposal = await Promise.resolve(ask)
      .then((asked) => this.options.router(asked))
      .catch(() => false as const)
      .finally(() => this.working--)

    if (this.unasked === utterance) this.unasked = undefined
    if (this.done || utterance.revision !== this.ledger.revision) return
    // A request is whole once the voice hands it over; until then more of it may come.
    if (proposal && !task && proposal.name === 'send_to_bot' && !bareAnswer(utterance.text)) {
      task = this.waitingTask ?? null
      this.waitingTask = undefined
      if (!task) {
        this.routed = utterance.revision - 1

        return
      }
    }
    // What the router found nothing in is no part of the next request.
    if (!proposal) this.unsent.clear()
    if (proposal) await this.act(proposal, utterance, task, said)
    else if (task !== null && task === this.latestTask)
      this.say(
        this.held(utterance) ?? (proposal === false ? SAID.notSent : SAID.nothing),
        'commentary',
        task,
      )
  }

  private async act(proposal: Proposal, utterance: Utterance, task: string | null, said: Said) {
    const { chat } = this.options

    if (proposal.name === 'send_to_bot') {
      const ask = this.cards.card?.ask
      const tapped = ask?.kind === 'open' && onlyByTap(ask, this.options.car)

      // A yes or no while a card waits is for the card, whatever the router made of it. So is all
      // that is said to an approval asked as a question in the car: the Bot would take it for a yes.
      if (this.cards.waits() && (tapped || bareAnswer(utterance.text)))
        return this.answered(this.cards.card?.id ?? '', utterance, task, said)
      const echo = this.held(utterance)

      if (!echo) this.unsent.clear()
      const held = echo ?? this.again.hold(said.text, utterance, this.cards.waits())

      if (held) this.say(held, 'commentary', task)
      else await this.bot.send(said.text, task)
    } else if (proposal.name === 'bot_status') {
      const [working, waiting] = await Promise.all([chat.working(), chat.asks()])

      this.sayData(botStatus(working, this.cards.card?.id ?? waiting.length), task)
    } else if (proposal.name === 'answer_approval')
      await this.answered(proposal.card, utterance, task, said, proposal.answer)
    else this.goodbye(utterance, task)
  }

  private async answered(
    card: string,
    utterance: Utterance,
    task: string | null,
    said: Said,
    judged?: Judged,
  ) {
    const result = await answerCard(this, card, utterance, said, judged)

    this.unsent.clear()
    await this.took(card, result, task)
  }

  /** A button of the app for the card being read (card-answer.ts). */
  readonly tapped = (card: string, allow: boolean) => {
    void this.tap(card, allow, this.clock.now() + HEARING_MAX_MS)
  }

  /** What is being said or understood may be a no, which wins over a yes tapped meanwhile. */
  private async tap(card: string, allow: boolean, until: number) {
    if (this.done || this.notes.lost) return
    const hearing = allow && (this.routing > 0 || this.ledger.listening())

    if (!hearing) return this.took(card, await tapCard(this, card, allow), null)
    if (this.clock.now() >= until) return this.took(card, 'tap', null)
    this.clock.after(HEARING_MS, () => void this.tap(card, allow, until))
  }

  private async took(card: string, result: ApprovalResult | undefined, task: string | null) {
    this.say(await answerSaid(this, card, result, this.notes.lost), 'commentary', task)
  }

  /** A goodbye counts only as the person's own words (rule 4.3); it ends once its sentence played. */
  private goodbye(utterance: Utterance, task: string | null) {
    if (!this.ledger.ownWords(utterance)) return this.say(SAID.stays, 'thinking', task)
    this.done = true
    afterGoodbye(this.clock, this.ledger, () => this.options.end('goodbye'))
  }
}
