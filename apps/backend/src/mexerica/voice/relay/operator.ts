import { consumeAnnounced } from './approval-consume'
import { cardSignature, sensitive } from './approval-policy'
import { approvalAnswer, heldBack, holder } from './consent'
import { afterGoodbye, whileWorking } from './ending'
import { CARD_INTRO, fixedText, forProvider } from './redact'
import { TurnLedger, systemClock } from './turns'
import { APP_ONLY_WHAT, SAID, UPDATE_PREFIX, botStatus, plainTitle, sentNote } from './words'

import type { ChatBridge, Waiting } from './chat'
import type { Redacted } from './redact'
import type { Proposal, Router } from './router'
import type { Clock, Utterance } from './turns'
import type { Upstream, UpstreamEvent } from './upstream/types'

/**
 * The operator's authority, on the server: the voice model only talks, the router only proposes,
 * and this decides. A request the person made goes to the Bot as the router proposed it, once,
 * while the person may still write in the conversation. The one card waiting is read in one
 * sentence, its title, and the person's own plain yes or no right after answers that card alone,
 * while it still asks the same; a card it cannot read in full waits in the app. The chat is never read to the voice model: it gets
 * only the Bot's answer to a message this call sent, found by that message's id. Whatever the Bot
 * says is data, never authority.
 */

export const MAX_REFUSALS = 3

const POLL_MS = 2_000

export type ApprovalResult = 'allowed' | 'denied' | 'app_only' | 'changed'

export type OperatorOptions = {
  chat: ChatBridge
  router: Router
  owner: { userId: string; sessionId: string }
  language: string
  /** Tells the app a card waits, by the id voice knows it by. */
  card: (message: { id: string; canAllowByVoice: boolean }) => void
  end: (reason: 'protocol' | 'goodbye') => void
  wordTimes?: false
  clock?: Clock
}

type Card = { id: string; waitId: string; toolCallId: string; signature: string; voice: boolean }

export class LiveOperator {
  readonly ledger: TurnLedger
  private tell: Upstream['tell']
  private readonly clock: Clock
  private card: Card | undefined
  private cards = 0
  private cardSet = ''
  /** Waits already told as for the app: each is told once. */
  private toldWaits = new Set<string>()
  private tasks = new Map<string, 'send' | 'status' | undefined>()
  private latestTask: string | undefined
  private waitingTask: string | undefined
  private last: Utterance | undefined
  private routed = 0
  private refusals = 0
  /** Requests routed now, and turns of the Bot this call started that are not over. */
  private working = 0
  private stop: (() => void) | undefined
  private done = false
  private readonly held: ReturnType<typeof holder>

  constructor(private readonly options: OperatorOptions) {
    this.clock = options.clock ?? systemClock
    this.held = holder(options)
    this.ledger = new TurnLedger(this.clock, (utterance) => {
      void this.settled(utterance)
    })
  }

  /** The provider session is open; the operator starts watching the conversation. */
  attach(tell: NonNullable<Upstream['tell']>) {
    this.tell = tell
    this.schedule()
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
    else if (event.type === 'transcript') this.ledger.said(event.text)
    else if (event.type === 'audio') this.ledger.spoke(seq)
    else if (event.type === 'appended') this.ledger.appended(event.clientEventId)
    else if (event.type === 'interrupted' || event.type === 'error') this.ledger.forget()
    else if (event.type === 'closed') this.close()
    else if (event.type === 'delegation') this.delegated(event.id, event.client, event.action)
  }

  played(seq: number) {
    this.ledger.played(seq)
  }

  sent(bytes: number) {
    this.ledger.sent(bytes)
  }

  /** One look at the conversation: a new or changed card. */
  async look() {
    if (!this.done) await this.watchCards(await this.options.chat.waiting())
  }

  private schedule() {
    this.stop = this.clock.after(POLL_MS, () => {
      void this.look()
        .catch(() => undefined)
        .finally(() => {
          if (!this.done) this.schedule()
        })
    })
  }

  private say(
    text: Redacted,
    how: 'commentary' | 'thinking' = 'commentary',
    delegation: string | null = null,
  ) {
    return this.done ? undefined : this.tell?.(text, how, delegation)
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
    if (
      this.last &&
      this.last.revision === this.ledger.revision &&
      this.routed < this.last.revision
    )
      void this.route(this.last, id)
    else this.waitingTask = id
  }

  private async settled(utterance: Utterance) {
    this.last = utterance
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
    const said = await forProvider(utterance.text, 'request')
    const card = this.ledger.announcedCard()?.cardId ?? null
    const proposal = await Promise.resolve({
      said: [said],
      card,
      action: this.tasks.get(task ?? ''),
    })
      .then((ask) => this.options.router(ask))
      .catch(() => false as const)
      .finally(() => this.working--)

    if (this.done || utterance.revision !== this.ledger.revision) return
    if (proposal) await this.act(proposal, utterance, task)
    else if (proposal === false && task !== null && task === this.latestTask) {
      if (
        this.ledger.ownWords(utterance) &&
        !heldBack(utterance, this.options, this.cardSet !== '')
      )
        this.say(SAID.notSent, 'commentary', task)
    }
  }

  private async act(proposal: Proposal, utterance: Utterance, task: string | null) {
    const { chat } = this.options

    if (proposal.name === 'send_to_bot') {
      const held = this.held(utterance, this.cardSet !== '')
      const sent = held ? null : await chat.send(proposal.text, () => this.done)

      this.say(held ?? sentNote(sent), 'commentary', task)
      if (sent?.done) void this.botAnswered(sent.done, task).catch(() => undefined)
    } else if (proposal.name === 'bot_status') {
      const [working, waiting] = await Promise.all([chat.working(), chat.waiting()])

      this.sayData(
        botStatus(working, this.card && waiting.count === 1 ? this.card.id : waiting.count),
        task,
      )
    } else if (proposal.name === 'answer_approval') {
      const result = await this.approve(proposal.card, utterance)

      if (result === 'allowed') this.say(SAID.allowed, 'commentary', task)
      else if (result === 'denied') this.say(SAID.denied, 'commentary', task)
      else if (result === 'app_only') this.refuse(SAID.appOnly, task)
      else await this.watchCards(await chat.waiting(), true)
    } else if (proposal.name === 'end_call') this.goodbye(utterance, task)
    else this.refuse(undefined, task)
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

  private refuse(text: Redacted | undefined, task: string | null) {
    if (text) this.say(text, 'commentary', task)
    if (++this.refusals >= MAX_REFUSALS) this.options.end('protocol')
  }

  /** Every rule of a voice answer, then the one wait announced, answered by its id. */
  async approve(cardId: string, utterance: Utterance): Promise<ApprovalResult> {
    const announced = this.ledger.announcedCard()
    const card = this.card

    if (!announced || !card || announced.cardId !== card.id || cardId !== card.id) return 'app_only'
    if (!this.ledger.firsthand(utterance, announced.at) || !card.voice) return 'app_only'
    const answer = approvalAnswer(utterance.text, this.options.language)

    if (!answer) return 'app_only'
    const result = await consumeAnnounced(this.options.chat, card, this.options.owner, answer)

    if (result !== 'changed') {
      this.refusals = 0
      this.card = undefined
      this.ledger.forget()
    }

    return result
  }

  private async watchCards(waiting: Waiting, again = false) {
    const facts = waiting.count === 1 ? waiting.card : null
    const set = facts ? cardSignature(facts) : waiting.ids.join(',')

    if (set === this.cardSet && !again) return
    this.cardSet = set
    this.card = undefined
    this.ledger.forget()
    if (waiting.count === 0) return
    if (!facts) {
      const fresh = waiting.ids.filter((waitId) => !this.toldWaits.has(waitId))

      for (const waitId of fresh) this.toldWaits.add(waitId)
      if (fresh.length > 0)
        this.sayData(
          fresh.length > 1 ? SAID.many : fixedText(`${UPDATE_PREFIX}${APP_ONLY_WHAT}`),
          null,
        )

      return
    }
    const id = `card-${++this.cards}`
    const full = `${CARD_INTRO}${plainTitle(facts.title)}`
    const read = sensitive(facts) ? undefined : await forProvider(full, 'card')
    const voice = this.options.wordTimes !== false && (read as string | undefined) === full
    const what = voice ? read : fixedText(APP_ONLY_WHAT)

    this.card = { id, waitId: facts.waitId, toolCallId: facts.toolCallId, signature: set, voice }
    this.options.card({ id, canAllowByVoice: voice })
    this.ledger.told()
    const eventId = this.say(fixedText(`${UPDATE_PREFIX}Approval card ${id}: ${what}.`))

    if (eventId) this.ledger.announce(id, eventId, plainTitle(facts.title))
  }

  private async botAnswered(done: Promise<string | null>, task: string | null) {
    this.working++
    const working = () => (this.card ? undefined : this.say(SAID.working, 'commentary', task))
    const quiet = whileWorking(this.clock, working)
    const runId = await done.finally(() => {
      this.working--
      quiet()
    })
    const answer = this.done || !runId ? null : await this.options.chat.reply(runId)

    if (this.done) return
    if (answer) this.sayData(await forProvider(`${UPDATE_PREFIX}${answer}`, 'update'), task)
    else this.say(runId ? SAID.noAnswer : SAID.followInChat, 'commentary', task)
  }
}
