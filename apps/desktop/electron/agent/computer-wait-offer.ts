// Mexerica (MEP-796): the server's offer, mid-send, to hold a message for its offline computer.
import { computerWaitOffer } from '../../src/mexerica/computer-wait/contract.ts'

/** A 409 `computer_wait_available` with its details; anything else is not the offer. */
export function computerWaitOfferEvent(code: unknown, message: string, details: unknown) {
  if (code !== 'computer_wait_available') return null
  const offer = computerWaitOffer({ code, details })

  return offer ? { type: 'computer-wait-offer' as const, message, offer } : null
}
