import { ObjectId } from 'mongodb'

import { normalizeConversationTriggerRun } from '@/lib/agent/conversation-trigger-run'
import { agentConversations, getReadableConversation } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/access'
import { AppError } from '@/lib/errors'
import { withoutHiddenSessions } from '@/lib/identity/token-team-scope'
import { fileTransferGroups } from '@/models'

const PAGE_SIZE = 24

type AlbumRow = {
  id: ObjectId
  groupId: ObjectId
  sessionId: string
  fileName: string
  contentType: string
  receivedAt: Date
  expiresAt: Date
}

/** The album starts at an owned Work and includes its directly nested Work only. */
export async function workImageAlbum(
  teamId: string,
  userId: string,
  sessionId: string,
  cursor?: { at: Date; id: ObjectId },
) {
  const parent = await getReadableConversation(sessionId, userId, teamId)

  if (
    !parent ||
    parent.userId !== userId ||
    parent.teamId !== teamId ||
    parent.kind === 'channel' ||
    parent.external ||
    normalizeConversationTriggerRun(parent.metadata) ||
    isBot(parent)
  )
    throw new AppError(404, 'not_found', 'Work not found')

  const children = await agentConversations()
    .find(
      {
        ...withoutHiddenSessions(),
        teamId,
        userId,
        parentSessionId: sessionId,
        external: { $exists: false },
        kind: { $ne: 'channel' },
        avatar: { $exists: false },
      },
      { projection: { sessionId: 1, title: 1 } },
    )
    .toArray()
  const sources = new Map([
    [sessionId, parent.title],
    ...children.map(({ sessionId, title }) => [sessionId, title] as const),
  ])
  const now = new Date()
  const rows = await fileTransferGroups()
    .aggregate<AlbumRow>([
      {
        $match: {
          teamId: new ObjectId(teamId),
          sessionId: { $in: [...sources.keys()] },
          direction: 'download',
          status: { $in: ['ready', 'partial'] },
          expiresAt: { $gt: now },
        },
      },
      {
        $lookup: {
          from: 'file_transfer_items',
          localField: '_id',
          foreignField: 'groupId',
          pipeline: [
            {
              $match: {
                teamId: new ObjectId(teamId),
                status: 'ready',
                contentType: /^image\//iu,
                expiresAt: { $gt: now },
                deliveredAt: { $exists: false },
              },
            },
            {
              $project: { fileName: 1, contentType: 1, finalizedAt: 1, createdAt: 1, expiresAt: 1 },
            },
          ],
          as: 'image',
        },
      },
      { $unwind: '$image' },
      {
        $project: {
          _id: 0,
          id: '$image._id',
          groupId: '$_id',
          sessionId: 1,
          fileName: '$image.fileName',
          contentType: '$image.contentType',
          receivedAt: { $ifNull: ['$image.finalizedAt', '$image.createdAt'] },
          expiresAt: { $min: ['$expiresAt', '$image.expiresAt'] },
        },
      },
      ...(cursor
        ? [
            {
              $match: {
                $or: [
                  { receivedAt: { $lt: cursor.at } },
                  { receivedAt: cursor.at, id: { $lt: cursor.id } },
                ],
              },
            },
          ]
        : []),
      { $sort: { receivedAt: -1, id: -1 } },
      { $limit: PAGE_SIZE + 1 },
    ])
    .toArray()
  const last = rows[PAGE_SIZE - 1]

  return {
    readAt: now.toISOString(),
    next:
      rows.length > PAGE_SIZE && last
        ? `${last.receivedAt.getTime()}.${last.id.toHexString()}`
        : null,
    images: rows.slice(0, PAGE_SIZE).map((row) => ({
      ...row,
      id: row.id.toHexString(),
      groupId: row.groupId.toHexString(),
      source: sources.get(row.sessionId)!,
      receivedAt: row.receivedAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
    })),
  }
}
