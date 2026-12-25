import { whileWorking } from './ending'
import { forProvider } from './redact'
import { SAID, UPDATE_PREFIX, sentNote } from './words'

import type { Again } from './again'
import type { CallTimings } from './call-timings'
import type { CardReader } from './card-reader'
import type { ChatBridge } from './chat'
import type { Clock } from './clock'
import type { Redacted } from './redact'

type Sending = {
  clock: Clock
  chat: ChatBridge
  cards: CardReader
  again: Again
  timings: CallTimings
  over: () => boolean
  say: (text: Redacted, task: string | null) => void
  /** The Bot's own words, as data. */
  data: (text: Redacted, task: string | null) => void
}

/** Sends the Bot what the person asked for, and tells the voice model what came of it. */
export class BotRequests {
  /** Turns of the Bot this call started that are not over. */
  running = 0

  constructor(private readonly options: Sending) {}

  async send(text: string, task: string | null) {
    const { again, cards, chat, over, say, timings } = this.options
    const sent = await chat.send(text, over)

    if (sent && !sent.closed) again.took(text)
    say(sentNote(sent, cards.readWhole() !== undefined), task)
    if (sent?.done) void this.answered(sent.done, task, timings.sent()).catch(() => undefined)
  }

  private async answered(done: Promise<string | null>, task: string | null, timed: () => void) {
    const { cards, chat, clock, data, over, say } = this.options

    this.running++
    const quiet = whileWorking(clock, () => (cards.card ? undefined : say(SAID.working, task)))
    const sent = await done.finally(() => {
      this.running--
      quiet()
    })
    const answer = over() || !sent ? null : await chat.reply(sent)

    if (over()) return
    timed()
    if (answer) data(await forProvider(`${UPDATE_PREFIX}${answer}`, 'update'), task)
    else say(sent ? SAID.noAnswer : SAID.followInChat, task)
  }
}
