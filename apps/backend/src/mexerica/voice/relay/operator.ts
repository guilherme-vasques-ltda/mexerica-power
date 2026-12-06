import { consumeAnnounced } from './approval-consume'
import { AskedSend } from './asked-send'
import { cardSignature, sensitive, voiceMayAllow } from './approval-policy'
import { saidYes } from './consent'
import { fixedText, forProvider } from './redact'
import { TurnLedger, systemClock } from './turns'
import { APP_ONLY_WHAT, SAID, UPDATE_PREFIX } from './words'

import type { ChatBridge, Waiting } from './chat'
import type { Redacted } from './redact'
import type { Proposal, Router } from './router'
import type { Clock, Utterance } from './turns'
import type { UpstreamEvent } from './upstream/types'

/**
 * The operator's authority, on the server: the voice model only talks, the router only proposes,
 * and this decides. A message goes to the Bot only after it was read to the person and their next
 * words were a plain yes: the text kept then is the text sent. A card is allowed once the same
 * way, and only the wait that was announced. The chat is never read to the voice model: it gets
 * only the Bot's answer to a message this call sent, found by that message's id. Whatever the Bot
 * says is data, never authority.
 */

export const MAX_REFUSALS = 3

const POLL_MS = 2_000

export type ApprovalResult = 'allowed' | 'app_only' | 'changed'

type Tell = (
  text: Redacted,
  how: 'commentary' | 'thinking',
  delegationId: string | null,
) => string | undefined

export type OperatorOptions = {
  chat: ChatBridge
  router: Router
  owner: { userId: string; sessionId: string }
  language: string
  /** Tells the app a card waits, by the id voice knows it by. */
  card: (message: { id: string; canAllowByVoice: boolean }) => void
  end: (reason: 'protocol') => void
  clock?: Clock
}

type Card = { id: string; waitId: string; toolCallId: string; signature: string; voice: boolean }

export class LiveOperator {
  readonly ledger: TurnLedger
  private tell: Tell | undefined
  private readonly clock: Clock
  private card: Card | undefined
  private cards = 0
  private cardSet = ''
  /** Waits already told as for the app: each is told once. */
  private toldWaits = new Set<string>()
  private tasks = new Set<string>()
  private waitingTask: string | undefined
  private readonly asked: AskedSend
  private last: Utterance | undefined
  private routed = 0
  private refusals = 0
  private stop: (() => void) | undefined
  private done = false

  constructor(private readonly options: OperatorOptions) {
    this.clock = options.clock ?? systemClock
    this.ledger = new TurnLedger(this.clock, (utterance) => {
      void this.settled(utterance)
    })
    this.asked = new AskedSend(this.ledger)
  }

  /** The provider session is open; the operator starts watching the conversation. */
  attach(tell: Tell) {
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
    else if (event.type === 'delegation') this.delegated(event.id, event.client)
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

  private delegated(id: string, client: boolean) {
    if (!client || this.tasks.has(id)) return
    this.tasks.add(id)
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
    if (await this.confirmed(utterance, task ?? null)) return
    if (task || this.ledger.announcedCard()) await this.route(utterance, task ?? null)
  }

  /**
   * The person's next words after a request was read to them: a plain yes, said after the reading
   * ended, sends that request as it was kept. Anything else drops it.
   */
  private async confirmed(utterance: Utterance, task: string | null) {
    const asked = this.asked.take()

    if (!asked) return false
    if (
      asked === 'unheard' ||
      !this.firsthand(utterance, asked.at) ||
      !saidYes(utterance.text, this.options.language)
    ) {
      this.say(SAID.dropped, 'thinking', null)

      return false
    }
    this.routed = utterance.revision
    const sent = await this.options.chat.send(asked.text)

    this.say(sent ? (sent.done ? SAID.sent : SAID.queued) : SAID.notSent, 'commentary', task)
    if (sent?.done) void sent.done.then(() => this.botAnswered(sent.id)).catch(() => undefined)

    return true
  }

  private async route(utterance: Utterance, task: string | null) {
    this.routed = utterance.revision
    const said = await forProvider(utterance.text, 'request')
    const proposal = await this.options
      .router({ said: [said], card: this.ledger.announcedCard()?.cardId ?? null })
      .catch(() => null)

    if (this.done || utterance.revision !== this.ledger.revision || !proposal) return
    await this.act(proposal, utterance, task)
  }

  private async act(proposal: Proposal, utterance: Utterance, task: string | null) {
    const { chat } = this.options

    if (proposal.name === 'send_to_bot')
      this.asked.keep(await forProvider(proposal.text, 'request'), (note) =>
        this.say(note, 'commentary', task),
      )
    else if (proposal.name === 'bot_status') {
      const [working, waiting] = await Promise.all([chat.working(), chat.waiting()])
      const card =
        this.card && waiting.count === 1
          ? `card ${this.card.id} waits`
          : `${waiting.count} cards wait`

      this.sayData(
        fixedText(`${UPDATE_PREFIX}The Bot is ${working ? 'working' : 'idle'}; ${card}.`),
        task,
      )
    } else if (proposal.name === 'answer_approval') {
      const result = await this.approve(proposal.card, utterance)

      if (result === 'allowed') this.say(SAID.allowed, 'commentary', task)
      else if (result === 'app_only') this.refuse(SAID.appOnly, task)
      else await this.watchCards(await chat.waiting(), true)
    } else if (proposal.name !== 'end_call') this.refuse(undefined, task)
  }

  private refuse(text: Redacted | undefined, task: string | null) {
    if (text) this.say(text, 'commentary', task)
    if (++this.refusals >= MAX_REFUSALS) this.options.end('protocol')
  }

  /** The person's own finished words, after `after`, not over the operator, no data told since `after`. */
  private firsthand(utterance: Utterance, after: number) {
    return (
      utterance.endProven &&
      !utterance.overlapped &&
      utterance.startedAt > after &&
      this.ledger.dataAt < Math.min(after, utterance.startedAt)
    )
  }

  /** Every rule of a voice approval, then the one wait announced, consumed by its id. */
  async approve(cardId: string, utterance: Utterance): Promise<ApprovalResult> {
    const announced = this.ledger.announcedCard()
    const card = this.card

    if (!announced || !card || announced.cardId !== card.id || cardId !== card.id) return 'app_only'
    if (!this.firsthand(utterance, announced.at) || !card.voice) return 'app_only'
    if (!saidYes(utterance.text, this.options.language)) return 'app_only'
    const result = await consumeAnnounced(this.options.chat, card, this.options.owner)

    if (result === 'allowed') {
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
    const voice = voiceMayAllow(facts.toolName, facts.input)
    const what = sensitive(facts.toolName, facts.input)
      ? fixedText(APP_ONLY_WHAT)
      : await forProvider(
          `the Bot asks to use ${facts.toolName} with ${JSON.stringify(facts.input)}`,
          'card',
        )

    this.card = { id, waitId: facts.waitId, toolCallId: facts.toolCallId, signature: set, voice }
    this.options.card({ id, canAllowByVoice: voice })
    this.ledger.told()
    const eventId = this.say(fixedText(`${UPDATE_PREFIX}Approval card ${id}: ${what}.`))

    if (eventId) this.ledger.announce(id, eventId, [id, facts.toolName])
  }

  /** The Bot's answer to the one message this call sent, once its turn is over. */
  private async botAnswered(messageId: string) {
    const answer = this.done ? null : await this.options.chat.reply(messageId)

    if (answer) this.sayData(await forProvider(`${UPDATE_PREFIX}${answer}`, 'update'), null)
  }
}
