// Which Vault items a cloud computer's work may be given: those its person turned on for the project
// and that are theirs. Another person's shared item would take a device of that person to wrap it.
import { agentConversations } from '@/lib/agent/db/shared'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { items as vaultItems } from '@/lib/vault'

import { agentWroteWaiting } from '../chrome-extension/agent-wrote'
import { canSeeProject } from '../projects/access'
import { mongoProjectStore } from '../projects/store'
import { projectAbove } from '../projects/vault/above'
import { sharedIn } from '../projects/vault/shared'
import { choicesOf } from '../projects/vault/store'
import { keptByApp } from '../vault-kept'

import type { ProjectDoc } from '../projects/schema'
import type { CloudWorkOwner } from './computer'

export type OfferedKey = { id: string; name: string; updatedAt: Date }
export type KeysOffer = { project: Pick<ProjectDoc, '_id' | 'name'>; items: OfferedKey[] }

/** Null when the work is in no project its person sees now. */
export async function offeredKeys({
  workId,
  teamId,
  userId,
}: CloudWorkOwner): Promise<KeysOffer | null> {
  // A deleted Agent's computer outlives the conversation that would say which project.
  if (!(await agentConversations().findOne({ sessionId: workId, teamId }))) return null
  const projectId = await projectAbove(workId, teamId)
  const project = projectId && (await mongoProjectStore.get(teamId, projectId))

  if (!project || !canSeeProject(project, userId)) return null
  const [rows, shared] = await Promise.all([choicesOf(project, [userId]), sharedIn(project)])
  // No list means the person never chose, which is no yes for a computer that is not theirs.
  const ids = [
    ...(rows.get(userId)?.items ?? []),
    ...shared.filter((one) => one.on && one.owner === userId).map((one) => one.item),
  ]
  const docs = ids.length
    ? await vaultItems()
        .find({ _id: { $in: ids }, userId }, { projection: { name: 1, updatedAt: 1 } })
        .sort({ name: 1 })
        .toArray()
    : []

  return {
    project: { _id: project._id, name: project.name },
    items: docs
      .filter(({ name }) => !keptByApp(name))
      .map(({ _id, name, updatedAt }) => ({ id: _id, name, updatedAt })),
  }
}

/** Whether all that waits was written by its person, in an app they are signed in to. */
export async function askedByItsPerson({ workId, userId }: CloudWorkOwner): Promise<boolean> {
  const waiting = await listPendingUserMessages(userId, workId)

  return (
    waiting.length > 0 &&
    waiting.every(
      (item) =>
        item.chat?.signedIn === true &&
        !item.byAgent &&
        (item.actorUserId ?? userId) === userId &&
        !agentWroteWaiting(item),
    )
  )
}
