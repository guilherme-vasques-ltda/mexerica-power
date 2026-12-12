import { agentMessages } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'

import { learnAutonomy, useAutonomy } from './autonomy'
import { privatePost } from './autonomy-context'
import { criterionId, digest, owner, rules } from './autonomy-store'

import type { BergaHandoff } from './autonomy'
import type { Proposal, Scope } from './proposal-store'

type Source = Scope & { sessionId: string; originChannelId?: string; ownerRequestId?: string }

// Use the same identifier on repeated wakes of a private channel. The last
// post has to be the one actually delivered to this Bot, from its owner.
export async function freshHandoff(source: Source, turnKey: string) {
  const { originChannelId, sessionId, userId } = source

  if (!originChannelId)
    return source.ownerRequestId === turnKey && turnKey ? digest([turnKey]) : undefined
  const post = await privatePost(source, originChannelId)

  if (!post) return
  const wake = await agentMessages().findOne(
    { sessionId, userId, role: 'user' },
    { sort: { index: -1 }, projection: { 'metadata.channelPost.id': 1, 'metadata.sender.id': 1 } },
  )

  if (
    wake?.metadata?.sender.id !== `channel:${originChannelId}` ||
    wake.metadata.channelPost?.id !== post
  )
    return

  return digest([originChannelId, post])
}

export function asHandoff(p: Proposal): BergaHandoff | undefined {
  if (p.action.kind !== 'handoff') return

  return {
    ...owner(p),
    originSessionId: p.originSessionId,
    originChannelId: p.originChannelId,
    ...p.action,
  }
}

export async function authorizeHandoff(p: Proposal) {
  const input = asHandoff(p)

  if (!input || !p.ownerEvent || p.decision) return false

  return useAutonomy(input, p.ownerEvent, p.createdAt)
}

export async function noteHandoff(p: Proposal, accepted: boolean, requestId?: string) {
  const input = asHandoff(p)

  if (!input) return
  try {
    if (p.automatic && p.ownerEvent && requestId) {
      await rules().updateOne(
        {
          ...owner(p),
          _id: criterionId(input),
          status: 'active',
          usedEvents: digest([p.ownerEvent]),
        },
        { $set: { lastRequestId: requestId } },
      )

      return
    }
    if (!p.automatic && (!accepted || p.ownerEvent))
      await learnAutonomy(input, p.ownerEvent ?? p._id, accepted)
  } catch (error) {
    // A successful native handoff must never be attempted twice to record a sample.
    logError('berga.autonomy.observation_failed', error)
  }
}
