import { carCall } from './car'

import type { ChatBridge } from './chat'
import type { CallTicket } from './limits'
import type { LiveOperator } from './operator'

type Waits = Pick<ChatBridge, 'asks' | 'answer'>
type Options = {
  /** Whether the person may still answer in that conversation, checked before every read and answer. */
  may: (sessionId: string) => Promise<boolean>
  chat: (ticket: CallTicket) => Waits
}

/**
 * What waits in another conversation of the person, opened from the car's list while a call goes on
 * (MEP-2221). Until the app closes it, only that is read and answered, by the rules of any card; the
 * rest of the call stays with its own conversation.
 */
export class OtherWaits {
  private opened: Waits | undefined

  constructor(
    private readonly ticket: CallTicket,
    private readonly options: Options,
  ) {}

  /** While it is open, this call's screen has its Approve and Decline. */
  get car() {
    return this.opened ? 'buttons' : carCall(this.ticket)
  }

  /** What the app may ask of this call: nothing, unless it was opened with `opens`. */
  turns(operator: Pick<LiveOperator, 'cards' | 'look'>) {
    if (!this.ticket.opens) return

    return (sessionId: string | null) => {
      this.opened = sessionId === null ? undefined : this.checked(sessionId)
      operator.cards.turned(sessionId !== null)
      void operator.look().catch(() => undefined)
    }
  }

  private checked(sessionId: string): Waits {
    const waits = this.options.chat({ ...this.ticket, sessionId, cards: true })
    const may = () => this.options.may(sessionId)

    return {
      asks: async () => ((await may()) ? waits.asks() : []),
      answer: async (key, said) => ((await may()) ? waits.answer(key, said) : 'changed'),
    }
  }

  over(chat: ChatBridge): ChatBridge {
    return {
      ...chat,
      asks: () => (this.opened ?? chat).asks(),
      answer: (key, said) => (this.opened ?? chat).answer(key, said),
    }
  }
}
