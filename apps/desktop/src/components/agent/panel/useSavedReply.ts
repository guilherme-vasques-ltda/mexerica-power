import { useState } from 'react'

import { matchInputRequest } from './replyTarget'

import type { ConnectCardContextValue } from './connectCardContext'
import type { DecisionCardRef } from './replyTarget'

type SavedReply = {
  /** Names the secret and where it was saved, never its value. */
  text: string
  /** The question it answers, as it read when the secret was saved. */
  revision?: number
  phase: 'sending' | 'refused' | 'sendingAgain' | 'sent'
}

/**
 * The line that tells the Bot its secret was saved. One the composer refuses waits here, to be
 * sent again without saving again, until the Bot changes the question.
 */
export function useSavedReply(ctx: ConnectCardContextValue | null, card: DecisionCardRef) {
  const revision = matchInputRequest(card, ctx?.openQuestions ?? [])?.revision
  const [stored, setStored] = useState<SavedReply>()
  // It may change while the line is on its way.
  const changed =
    stored?.phase === 'refused' &&
    revision !== undefined &&
    stored.revision !== undefined &&
    revision !== stored.revision
  const reply = changed ? undefined : stored
  const held = stored?.phase === 'refused' || stored?.phase === 'sendingAgain'
  const deliver = async (line: Omit<SavedReply, 'phase'>, again: boolean) => {
    setStored({ ...line, phase: again ? 'sendingAgain' : 'sending' })
    let taken: boolean | void = false

    try {
      taken = await ctx?.send(line.text, card)
    } catch {
      // Nothing was sent: offered again, as a refusal.
    }
    setStored({ ...line, phase: taken === false ? 'refused' : 'sent' })
  }

  return {
    /** Whether a refused line is lost if the question changes now. */
    held,
    /** Sends the line of a secret just saved. */
    send: (text: string) => deliver({ text, revision }, false),
    sent: reply?.phase === 'sending' || reply?.phase === 'sent',
    /** Drops a refused line, as the Bot changes the question it was for. */
    forget: () => setStored((current) => (current?.phase === 'refused' ? undefined : current)),
    /** The composer refused the line: how to send it again. */
    refused:
      reply?.phase === 'refused' || reply?.phase === 'sendingAgain'
        ? {
            sending: reply.phase === 'sendingAgain',
            sendAgain: () => void deliver(reply, true),
          }
        : undefined,
  }
}
