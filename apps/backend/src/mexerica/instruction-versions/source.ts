import { isAgentCaller } from '@/mexerica/berga/guard'

import type { InstructionSource } from './store'

/**
 * The environment the server gives the request it makes itself for an approved settings card. A
 * request from outside never carries it, so no caller can claim an approval.
 */
export const APPROVED_CARD = { mexericaApprovedCard: true } as const

/** Who a save through the instructions route comes from, as the server knows it. */
export function instructionSourceOf(
  c: Parameters<typeof isAgentCaller>[0] & { env?: unknown },
): InstructionSource {
  if (c.env === APPROVED_CARD) return 'card'

  return isAgentCaller(c) ? 'bot' : 'person'
}
