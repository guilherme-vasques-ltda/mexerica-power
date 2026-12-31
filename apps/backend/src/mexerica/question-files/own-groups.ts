// What a question may point at: files this conversation pushed for its owner, who is the only
// one to read the card. A team-visible group ID alone is not permission to attach it.
import { ObjectId } from 'mongodb'

import { owner } from '@/lib/claude-code-preview/preview-tools/channel-members'
import { loadGroup } from '@/lib/file-transfer/service-shared'
import { fileTransferItems } from '@/models/diagrams'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { FileTransferGroup, FileTransferItem } from '@/models/diagrams'

export type OwnGroup = { group: FileTransferGroup; items: FileTransferItem[] }

const UNAVAILABLE = 'Attachment not available for this question.'

/** The groups with their files, or why one cannot be on this owner's card. */
export async function ownReadyGroups(
  ctx: PreviewToolContext,
  ownerUserId: string,
  ids: readonly string[],
): Promise<OwnGroup[] | string> {
  try {
    const self = await owner(ctx)

    if (self.teamId !== ctx.teamId || self.userId !== ownerUserId) return UNAVAILABLE
    const teamId = new ObjectId(ctx.teamId)
    const scope = { teamId, userId: self.userId, sessionId: self.sessionId }
    const groups = await Promise.all([...new Set(ids)].map((id) => loadGroup(scope, id)))

    if (groups.some((group) => group.userId !== self.userId || group.sessionId !== self.sessionId))
      return UNAVAILABLE
    if (groups.some((group) => group.direction !== 'download' || group.status !== 'ready'))
      return 'The files are not finished uploading.'
    if (groups.some((group) => group.deliveredAt || group.deliveredItemIds?.length))
      return UNAVAILABLE
    const found = await Promise.all(
      groups.map(async (group) => ({
        group,
        items: await fileTransferItems().find({ groupId: group._id, teamId }).toArray(),
      })),
    )
    const ready = found.every(
      ({ items }) =>
        items.length > 0 && items.every((item) => item.status === 'ready' && !item.deliveredAt),
    )

    return ready ? found : UNAVAILABLE
  } catch {
    return UNAVAILABLE
  }
}
