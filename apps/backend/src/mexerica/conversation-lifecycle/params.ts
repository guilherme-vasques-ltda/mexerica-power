import { AppError } from '@/lib/errors'

import { isLifecycleState } from './lifecycle'

import type { ConversationLifecycleState } from './contract'

/** The list's optional `lifecycle` query parameter; absent keeps the old list. */
export function parseLifecycleParam(
  raw: string | undefined,
): ConversationLifecycleState | undefined {
  if (raw == null) return undefined
  if (!isLifecycleState(raw)) {
    throw new AppError(400, 'invalid_request', "lifecycle must be 'active', 'settled' or 'snoozed'")
  }

  return raw
}

/** Query the list filters use for one viewer at one instant. */
export function lifecycleFilterQuery(
  lifecycle: ConversationLifecycleState,
  viewerUserId: string,
  now: Date,
  automatic = false,
): Record<string, unknown> {
  const settled = `memberSettledAt.${viewerUserId}`
  const snoozed = `memberSnoozedUntil.${viewerUserId}`

  if (lifecycle === 'settled') {
    const manual = { [settled]: { $exists: true } }

    return automatic ? { $or: [manual, { 'taskCompletion.members': viewerUserId }] } : manual
  }
  if (lifecycle === 'snoozed') return { [snoozed]: { $gt: now } }

  return {
    [settled]: { $exists: false },
    $or: [{ [snoozed]: { $exists: false } }, { [snoozed]: { $lte: now } }],
  }
}
