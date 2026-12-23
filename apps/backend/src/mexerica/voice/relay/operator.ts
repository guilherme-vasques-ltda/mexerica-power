import { bareAnswer, holder, verdictOf } from './consent'
import { afterGoodbye, repeating, whileWorking } from './ending'
import { forProvider } from './redact'
import { TurnLedger, systemClock } from './turns'
import { answersCard, backNote } from './operator-options'
import { VoiceNotes } from './voice-notes'
import { SAID, UPDATE_PREFIX, answerNote, askNote, botStatus, screenNote, sentNote } from './words'

import type { Ask } from './asks'
import type { Card, OperatorOptions } from './operator-options'
import type { Redacted } from './redact'
import type { Judged, Proposal } from './router'
import type { Clock, Utterance } from './turns'
import type { ApprovalResult } from './words'
import type { Upstream, UpstreamEvent } from './upstream/types'

/**
 * The call's hand in the conversation, on the server: the voice model only talks, the router only
 * proposes, and this decides. Whoever opened the call is the author of what is said in it, so a
 * request goes to the Bot as one they typed, in their exact words, once, while they may still
 * write in the conversation; nothing is asked because it was said. A card the Bot's own settings
 * raise is read aloud, one at a time, and their yes or no right after answers that card alone,
 * while it still asks the same. What the Bot says, a page or a tool in it included, is data: it
 * reaches the voice model marked as such, and the call's own voice heard again is no request.
 */

const POLL_MS = 2_000

/** What was said within this long of the last words belongs to the same request. */
const SAME_REQUEST_MS = 6_000

export class LiveOperator {
  readonly ledger: TurnLedger
  private readonly notes: VoiceNotes
  private readonly clock: Clock
  private card: Card | undefined
  private cards = 0
  private cardSet = ''
  /** Waits told as on the screen, with no text at hand here: each is told once. */
  private toldWaits = new Set<string>()
  private tasks = new Map<string, 'send' | 'status' | undefined>()
  private latestTask: string | undefined
  private waitingTask: string | undefined
  private last: Utterance | undefined
  private routed = 0
  /** What the person said and no request took yet, oldest first. */
  private unsent: Utterance[] = []
  /** Requests routed now, and turns of the Bot this call started that are not over. */
  private working = 0
  private stop: (() => void) | undefined
  private done = false
  private readonly held = holder()

  constructor(private readonly options: OperatorOptions) {
    this.clock = options.clock ?? systemClock
    this.notes = new VoiceNotes(this.clock)
    this.ledger = new TurnLedger(this.clock, (utterance) => {
      void this.settled(utterance)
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
      this.notes.resume()
    } else if (event.type === 'interrupted' || event.type === 'error') this.ledger.forget()
    else if (event.type === 'closed') this.close()
    else if (event.type === 'delegation') this.delegated(event.id, event.client, event.action)
  }

  readonly played = (seq: number) => this.ledger.played(seq)
  readonly sent = (bytes: number) => this.ledger.sent(bytes)

  /**
   * The provider session is gone, with its hand-overs and any card it read: the card is read and
   * asked again. A request already taken goes on and is never taken twice.
   */
  private lost() {
    const talking = this.ledger.talking()
    const { last } = this
    const open = last && !last.echo && this.routed < last.revision ? last : undefined

    const back = backNote(this.ledger, open)

    if (open && back === SAID.backRepeat) this.routed = open.revision
    this.waitingTask = undefined
    this.tasks.clear()
    this.card = undefined
    this.cardSet = ''
    this.notes.lose(talking, back)
  }

  /** One look at the conversation: a new or changed card, or work that reported back. */
  async look() {
    if (this.done || this.notes.lost) return
    await this.watchCards(await this.options.chat.asks())
    const news = this.done ? null : await this.options.chat.news()

    if (news) this.sayData(await forProvider(`${UPDATE_PREFIX}${news}`, 'update'), null)
  }

  private say(
    text: Redacted,
    how: 'commentary' | 'thinking' = 'commentary',
    delegation: string | null = null,
  ) {
    // A hand-over of a session that was lost has no one waiting for it: its answer is told alone.
    if (!this.done) this.notes.say(text, how, this.tasks.has(delegation ?? '') ? delegation : null)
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
    const before = this.unsent.at(-1)

    this.last = utterance
    if (before && utterance.endedAt - before.endedAt > SAME_REQUEST_MS) this.unsent = []
    if (!utterance.echo) this.unsent.push(utterance)
    const task = this.waitingTask

    this.waitingTask = undefined
    if (task || this.ledger.announcedCard()) await this.route(utterance, task ?? null)
  }

  /** Whether a request of this call is open or the Bot works on one it sent: no silence then. */
  busy() {
    return this.waitingTask !== undefined || this.working > 0
  }

  private async route(utterance: Utterance, task: string | null) {
    this.routed = utterance.revision
    this.working++
    const card = this.ledger.announcedCard()?.cardId ?? null
    const words = card || utterance.echo ? [utterance] : [...this.unsent]
    const said = await Promise.all(words.map(({ text }) => forProvider(text, 'request')))
    const ask = { said, card, action: this.tasks.get(task ?? '') }
    const proposal = await Promise.resolve(ask)
      .then((asked) => this.options.router(asked))
      .catch(() => false as const)
      .finally(() => this.working--)

    if (this.done || utterance.revision !== this.ledger.revision) return
    // What the router found nothing in is no part of the next request.
    if (!proposal) this.unsent = []
    if (proposal) await this.act(proposal, utterance, task, said.join(' '))
    else if (task !== null && task === this.latestTask)
      this.say(
        this.held(utterance) ?? (proposal === false ? SAID.notSent : SAID.nothing),
        'commentary',
        task,
      )
  }

  private async act(proposal: Proposal, utterance: Utterance, task: string | null, said: string) {
    const { chat } = this.options

    if (proposal.name === 'send_to_bot') {
      // A yes or no to a card that was not read out in full yet: it is read again, then answered.
      if (this.cardSet !== '' && bareAnswer(utterance.text)) {
        await this.watchCards(await chat.asks(), true)

        return
      }
      const held = this.held(utterance)

      if (!held) this.unsent = []
      const sent = held ? null : await chat.send(said, () => this.done)

      this.say(held ?? sentNote(sent), 'commentary', task)
      if (sent?.done) void this.botAnswered(sent.done, task).catch(() => undefined)
    } else if (proposal.name === 'bot_status') {
      const [working, waiting] = await Promise.all([chat.working(), chat.asks()])

      this.sayData(botStatus(working, this.card?.id ?? waiting.length), task)
    } else if (proposal.name === 'answer_approval') {
      const result = await this.approve(proposal.card, utterance, said, proposal.answer)

      this.unsent = []

      if (result === 'changed') await this.watchCards(await chat.asks(), true)
      else this.say(answerNote(result, this.card?.ask.kind === 'open'), 'commentary', task)
    } else this.goodbye(utterance, task)
  }

  /** A goodbye counts only as the person's own words (rule 4.3); it ends once its sentence played. */
  private goodbye(utterance: Utterance, task: string | null) {
    if (!this.ledger.ownWords(utterance)) {
      this.say(SAID.stays, 'thinking', task)

      return
    }
    this.done = true
    afterGoodbye(this.clock, this.ledger, () => this.options.end('goodbye'))
  }

  /** Every rule of a voice answer, then the one wait announced, answered by its id. */
  async approve(
    cardId: string,
    utterance: Utterance,
    said: string,
    judged?: Judged,
  ): Promise<ApprovalResult> {
    const { card } = this

    if (!card || cardId !== card.id || !answersCard(this.ledger, card.id, utterance, this.options))
      return 'changed'
    const verdict = verdictOf(utterance.text, this.options.language, judged)

    if (verdict === 'unclear' || (verdict === 'other' && card.ask.kind !== 'open')) return 'unclear'
    const result = await this.options.chat.answer(card.ask.key, { verdict, words: said })

    if (result !== 'taken') return result
    this.card = undefined
    this.ledger.forget()

    return verdict === 'yes' ? 'allowed' : verdict === 'no' ? 'denied' : 'answered'
  }

  /** Reads the first thing that waits; one for the screen only is told once, and holds none back. */
  private async watchCards(asks: Ask[], again = false) {
    for (const ask of asks)
      if (ask.kind === 'screen' && !this.toldWaits.has(ask.id)) {
        this.toldWaits.add(ask.id)
        this.sayData(await screenNote(ask), null)
      }
    const ask = asks.find(({ kind }) => kind !== 'screen')
    const set = ask?.key ?? ''

    if (set === this.cardSet && !again) return
    this.cardSet = set
    this.card = undefined
    this.ledger.forget()
    if (!ask) return
    const id = `${ask.kind === 'open' ? 'question' : 'card'}-${++this.cards}`
    const { title, text } = await askNote(id, ask)

    // Lost meanwhile: the next look reads it to the new session.
    if (this.cardSet !== set) return
    this.card = { id, ask }
    this.options.card({ id, canAllowByVoice: true })
    this.ledger.told()
    const eventId = this.done ? undefined : this.notes.once(text)

    if (eventId) this.ledger.announce(id, eventId, title)
  }

  private async botAnswered(done: Promise<string | null>, task: string | null) {
    this.working++
    const quiet = whileWorking(this.clock, () =>
      this.card ? undefined : this.say(SAID.working, 'commentary', task),
    )
    const sent = await done.finally(() => {
      this.working--
      quiet()
    })
    const answer = this.done || !sent ? null : await this.options.chat.reply(sent)

    if (this.done) return
    if (answer) this.sayData(await forProvider(`${UPDATE_PREFIX}${answer}`, 'update'), task)
    else this.say(sent ? SAID.noAnswer : SAID.followInChat, 'commentary', task)
  }
}
