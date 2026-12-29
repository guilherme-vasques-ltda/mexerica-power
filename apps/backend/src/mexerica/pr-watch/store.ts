import { agentConversations, resourceLinks } from '@/lib/agent/db'
import { linkFields } from '@/lib/agent/resource-updates'
import { resourceConversation } from '@/lib/agent/session-resources'
import { AppError } from '@/lib/errors'

import { DEFAULT_WATCH } from './policy'

import type { PrWatch } from './policy'
import type { AgentConversation } from '@/lib/agent/db'
import type { ResourceActor, SessionResource } from '@/lib/agent/session-resources'

export async function claimPrWatch(
  conversation: AgentConversation,
  resource: SessionResource,
  ciId: string,
  next: PrWatch,
): Promise<boolean> {
  const updated = await agentConversations().updateOne(
    {
      _id: conversation._id,
      linkedResources: {
        $elemMatch: {
          id: resource.id,
          state: 'open',
          'pullReview.ciId': ciId,
          'watch.lastCiId': { $ne: ciId },
          'watch.enabled': { $ne: false },
        },
      },
    },
    { $set: { 'linkedResources.$.watch': next } },
  )

  if (updated.modifiedCount) return true
  if (!conversation.resourceLinkRevision) return false
  const row = await resourceLinks().updateOne(
    {
      conversationId: conversation._id,
      'resource.id': resource.id,
      'resource.state': 'open',
      'resource.pullReview.ciId': ciId,
      'resource.watch.lastCiId': { $ne: ciId },
      'resource.watch.enabled': { $ne: false },
    },
    { $set: { 'resource.watch': next } },
  )

  return Boolean(row.modifiedCount)
}

export async function setPrWatchEnabled(
  actor: ResourceActor,
  resourceId: string,
  enabled: boolean,
): Promise<SessionResource> {
  const conversation = await resourceConversation(actor, true)
  const resource = conversation.linkedResources?.find(
    (entry) => entry.id === resourceId || entry.key === resourceId,
  )

  if (!resource) throw new AppError(404, 'not_found', 'Resource not found')
  if (resource.provider !== 'github' || resource.kind === 'issue')
    throw new AppError(
      400,
      'invalid_resource',
      'Review watch is only available for GitHub pull requests',
    )
  const current = resource.watch ?? DEFAULT_WATCH
  const updatedAt = new Date().toISOString()
  const watch: PrWatch = enabled
    ? { ...current, enabled: true, status: 'watching', attempts: 0, updatedAt }
    : { ...current, enabled: false, status: 'paused', updatedAt }
  const written = await agentConversations().updateOne(
    { sessionId: conversation.sessionId, 'linkedResources.id': resource.id },
    { $set: linkFields('linkedResources.$.', { watch }) },
  )

  if (written.matchedCount === 0)
    await resourceLinks().updateOne(
      { sessionId: conversation.sessionId, 'resource.id': resource.id },
      { $set: linkFields('resource.', { watch }) },
    )

  return { ...resource, watch }
}
