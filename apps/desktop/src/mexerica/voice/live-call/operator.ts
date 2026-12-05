import { waitingCard, waitingSet } from './approval.ts'
import { functionCalls, readsAnything } from './events.ts'
import { APP_ONLY_WHAT, botStatus, clip, messageText, recentMessages } from './reads.ts'

import type { FunctionCall } from './events.ts'
import type { CallConversation } from './reads.ts'

/**
 * The live call's operator, on this computer: the voice model carries what the person asks to the
 * Bot through the same chat the composer uses, reads the conversation back, and allows a waiting
 * card once only when the person asked for it out loud. Tools, memory and approvals stay with the
 * Bot. The design follows the voice operator of Mexerica Agents (Apache-2.0), rewritten here.
 */

export { waitingCard, voiceMayAllow } from './approval.ts'
export { functionCalls, toolOutputItem } from './events.ts'
export {
  APP_ONLY_WHAT,
  botStatus,
  botUpdateItem,
  MESSAGE_MAX_CHARS,
  messageText,
  RECENT_DEFAULT,
  RECENT_MAX,
  recentMessages,
  UPDATE_MAX_CHARS,
  UPDATE_PREFIX,
} from './reads.ts'
export type { FunctionCall, ProviderEvent } from './events.ts'
export type { WaitingCard } from './approval.ts'
export type { CallConversation } from './reads.ts'

export type CallBridge = {
  conversation(): CallConversation
  /** False when the chat did not take the message. */
  send(text: string): boolean
  /** Allows the waiting card once; the same as the card's own button. */
  allowOnce(card: string): void
}

const SEND_MAX_CHARS = 4000

/**
 * The operator's memory of the call: what the Bot already said, which card was announced, and
 * whether the person spoke since the last thing the call heard from the Bot.
 */
export class CallOperator {
  private seen = new Set<string>()
  private announcedCard: string | undefined
  /** The person spoke after the last Bot update and the last card: only then may voice allow. */
  private heardPerson = false
  private turn = 0
  /**
   * The turn the next response was asked in, and whether it answers words of the person the
   * provider confirmed. Set when a response is asked for, never when one arrives.
   */
  private asked: { turn: number; confirmed: boolean } | undefined
  private response: { id: string; turn: number; confirmed: boolean } | undefined
  /** The cards waiting, and a count that moves each time they change, however briefly. */
  private cards = ''
  private revision = 0
  /** The one card waiting when the person started to speak, and the count then. */
  private speechOn: string | undefined
  private speechRevision = -1
  /** The card (its signature) the finished turn may answer, while the waiting cards stay the same. */
  private heardOn: string | undefined
  endRequested = false

  private bridge: CallBridge

  constructor(bridge: CallBridge) {
    this.bridge = bridge
    const { messages } = bridge.conversation()

    for (const message of messages) this.seen.add(message.id)
    this.cards = waitingSet(messages)
  }

  /** Looks at the waiting cards; every change, even one undone since, moves the count. */
  observe(): number {
    const cards = waitingSet(this.bridge.conversation().messages)

    if (cards !== this.cards) {
      this.cards = cards
      this.revision++
    }

    return this.revision
  }

  /** The person started to speak: the turn can only be about the one card waiting now. */
  speaking() {
    const card = waitingCard(this.bridge.conversation().messages)

    this.turn++
    this.asked = undefined
    this.heardPerson = false
    this.heardOn = undefined
    this.speechRevision = this.observe()
    this.speechOn = card?.count === 1 ? card.signature : undefined
  }

  /** The provider confirmed a turn of the person speaking, and answers it on its own. */
  heard() {
    const unchanged = this.observe() === this.speechRevision

    this.turn++
    this.asked = { turn: this.turn, confirmed: true }
    this.heardPerson = true
    this.heardOn = unchanged ? this.speechOn : undefined
    this.speechOn = undefined
  }

  /**
   * A response began. It is the one asked for last, and answers the person only when that was
   * asked in the turn still open now: one that arrives after the person spoke again, or that
   * nobody asked for, runs no tool.
   */
  responseStarted(response: unknown) {
    const id = (response as { id?: unknown } | null)?.id
    const asked = this.asked

    this.asked = undefined
    this.response =
      typeof id === 'string'
        ? { id, turn: this.turn, confirmed: asked?.turn === this.turn && asked.confirmed }
        : undefined
  }

  /** The Bot's news goes in: nothing heard before it counts, and its answer may call no tool. */
  botUpdateResponse() {
    this.asked = { turn: this.turn, confirmed: false }
    this.heardPerson = false
    this.heardOn = undefined

    return { type: 'response.create', response: { tool_choice: 'none' } }
  }

  /**
   * The response that follows these tools' answers. After anything read from the chat or the Bot
   * it may only speak: what was read is data, and only a new turn of the person leads to an act.
   */
  continueResponse(calls: FunctionCall[]) {
    const reads = readsAnything(calls)

    this.asked = { turn: this.turn, confirmed: !reads }

    return reads ? this.botUpdateResponse() : { type: 'response.create' }
  }

  /** The provider refused something: no response asked for so far is on its way. */
  refused() {
    this.asked = undefined
  }

  /** A finished response's tools: none unless it completed and is still this turn's current one. */
  callsOf(response: unknown): FunctionCall[] {
    const done = response as { id?: unknown; status?: unknown } | null
    const current = this.response

    if (current && current.id === done?.id) this.response = undefined
    if (
      done?.status !== 'completed' ||
      !current?.confirmed ||
      current.id !== done.id ||
      current.turn !== this.turn
    ) {
      return []
    }

    return functionCalls(response)
  }

  /** What the Bot said or asked since the last look, for the call to hear; nothing while it works. */
  updates(): string[] {
    this.observe()
    const conversation = this.bridge.conversation()
    const found: string[] = []
    const card = waitingCard(conversation.messages)

    if (card && card.card !== this.announcedCard) {
      this.announcedCard = card.card
      found.push(
        card.voiceCanAllow
          ? `The Bot is waiting for an approval (card ${card.card}): ${card.what}. The person may allow it once by voice.`
          : `The Bot is waiting for an approval: ${APP_ONLY_WHAT}.`,
      )
    }
    if (!conversation.working) {
      for (const message of conversation.messages) {
        if (this.seen.has(message.id)) continue
        this.seen.add(message.id)
        const text = messageText(message)

        if (message.role === 'assistant' && text) found.push(`The Bot answered: ${text}`)
      }
    }
    if (found.length > 0) this.heardPerson = false

    return found
  }

  /** Runs one tool the voice model called; the answer is what the model reads back. */
  run(name: string, args: Record<string, unknown>): unknown {
    this.observe()
    const conversation = this.bridge.conversation()

    switch (name) {
      case 'send_to_bot': {
        const text = typeof args.text === 'string' ? args.text.trim() : ''

        if (!text) return { error: 'empty_request' }
        if (!conversation.canWrite) return { error: 'read_only_conversation' }
        if (!this.bridge.send(clip(text, SEND_MAX_CHARS))) return { error: 'not_sent' }

        return { sent: true }
      }
      case 'bot_status':
        return botStatus(conversation)
      case 'recent_messages':
        return recentMessages(conversation.messages, args.count)
      case 'answer_approval': {
        const card = waitingCard(conversation.messages)

        if (!card) return { error: 'no_such_card' }
        if (card.count > 1) return { app_only: true }
        if (card.card !== args.card) return { error: 'no_such_card' }
        if (!card.voiceCanAllow || !conversation.canWrite) return { app_only: true }
        const heardOn = this.heardPerson ? this.heardOn : undefined

        this.heardPerson = false
        this.heardOn = undefined
        if (heardOn !== card.signature || this.observe() !== this.speechRevision) {
          return { error: 'not_asked' }
        }
        const now = waitingCard(this.bridge.conversation().messages)

        if (now?.card !== card.card) return { error: 'no_such_card' }
        // The same id with another approval, tool or input is not the card the person heard.
        if (now.signature !== card.signature) return { error: 'not_asked' }
        this.bridge.allowOnce(card.card)

        return { allowed_once: true }
      }
      case 'end_call':
        if (!this.heardPerson) return { error: 'not_asked' }
        this.endRequested = true

        return { ending: true }
      default:
        return { error: 'unknown_tool' }
    }
  }
}
