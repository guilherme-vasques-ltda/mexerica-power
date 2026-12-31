import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import { allowedOut } from './held-questions'
import { channelGuard, source } from './store'
import { canFetch } from './turn-deadline'

import type { Link, Scope } from './store'

/** Only an opaque, revocable routing handle. No channel ids, rosters, titles or text. */
export async function pendingRooms(scope: Scope, binding: Link) {
  if (!binding.grants.some((grant) => grant.kind === 'room' && !grant.paused)) return []
  const link = await source(scope, binding._id)

  if (!link || link.bearer !== binding.bearer) return []
  const waiting = await allowedOut(
    scope,
    link.turns.filter((turn) => canFetch(turn, link.mongoNow)),
  )
  const rooms: string[] = []

  for (const { kind, channel, epoch, paused } of link.grants) {
    if (kind !== 'room' || paused) continue
    if (!waiting.some((turn) => turn.epoch === epoch)) continue
    try {
      const guard = await channelGuard(scope, channel)

      if (await agentConversations().findOne(guard, { projection: { _id: 1 } })) rooms.push(epoch)
    } catch (error) {
      if (!(error instanceof AppError && error.code === 'bridge_unavailable')) throw error
    }
  }

  return rooms
}
