// MEP-796: a queued message as the server lists it, on this computer's clock.
import { localDeadline } from './contract.ts'

import type { ComputerWaitRef } from './contract.ts'

type Listed = { computerWait?: ComputerWaitRef; offlineSince?: string }

/** One message of the server's queue listing, as the strip reads it. */
export type ListedQueued = Listed & { id: string; mine: boolean; text: string }

/**
 * A held send keeps its deadline, shifted to this computer's clock. An ordinary one waiting in
 * its short grace for an offline computer says since when, so its sender may promote it.
 */
export function withServerWait<T extends Listed>(local: T, item: Listed, serverNow?: string): T {
  const { offlineSince: _previous, ...rest } = local
  const wait = item.computerWait
  const listed = (
    !wait && item.offlineSince ? { ...rest, offlineSince: item.offlineSince } : rest
  ) as T
  const deadline = wait && localDeadline(wait.expiresAt, serverNow)

  if (!wait || !Number.isFinite(deadline)) return listed

  return {
    ...listed,
    computerWait: {
      ...wait,
      expiresAt: new Date(deadline!).toISOString(),
      serverExpiresAt: wait.expiresAt,
    },
  }
}
