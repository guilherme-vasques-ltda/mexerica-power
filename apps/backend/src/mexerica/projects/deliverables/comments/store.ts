import { db } from '@/lib/db'

import { COMMENT_LIMITS } from './schema'

import type { CommentReply, CommentStatus, DeliverableCommentDoc } from './schema'

export const deliverableComments = () =>
  db().collection<DeliverableCommentDoc>('mexerica_deliverable_comments')

export type CommentStore = {
  /** The comments past number `after`, in order, at most `limit`. */
  list(
    teamId: string,
    projectId: string,
    deliverableId: string,
    query: { status?: CommentStatus; after?: number; limit: number },
  ): Promise<DeliverableCommentDoc[]>
  get(teamId: string, projectId: string, id: string): Promise<DeliverableCommentDoc | null>
  count(teamId: string, projectId: string, deliverableId: string): Promise<number>
  insert(doc: DeliverableCommentDoc): Promise<void>
  /** Adds a reply; null when the thread already holds its limit. */
  reply(
    teamId: string,
    projectId: string,
    id: string,
    reply: CommentReply,
  ): Promise<DeliverableCommentDoc | null>
  setStatus(
    teamId: string,
    projectId: string,
    id: string,
    status: CommentStatus,
    userId: string,
    now: Date,
  ): Promise<DeliverableCommentDoc | null>
}

let indexes: Promise<unknown> | undefined

function ready() {
  indexes ??= Promise.all([
    deliverableComments().createIndex(
      { teamId: 1, projectId: 1, deliverableId: 1, number: 1 },
      { name: 'mexerica_deliverable_comments_deliverable', unique: true },
    ),
    deliverableComments().createIndex(
      { 'author.userId': 1 },
      { name: 'mexerica_deliverable_comments_author' },
    ),
    deliverableComments().createIndex(
      { 'replies.author.userId': 1 },
      { name: 'mexerica_deliverable_comments_reply_author' },
    ),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

export const mongoCommentStore: CommentStore = {
  list: (teamId, projectId, deliverableId, { status, after, limit }) =>
    deliverableComments()
      .find({
        teamId,
        projectId,
        deliverableId,
        ...(status ? { status } : {}),
        ...(after === undefined ? {} : { number: { $gt: after } }),
      })
      .sort({ number: 1 })
      .limit(limit)
      .toArray(),
  get: (teamId, projectId, id) => deliverableComments().findOne({ _id: id, teamId, projectId }),
  count: (teamId, projectId, deliverableId) =>
    deliverableComments().countDocuments({ teamId, projectId, deliverableId }),
  async insert(doc) {
    await ready()
    await deliverableComments().insertOne(doc)
  },
  reply: (teamId, projectId, id, reply) =>
    deliverableComments().findOneAndUpdate(
      {
        _id: id,
        teamId,
        projectId,
        [`replies.${String(COMMENT_LIMITS.replies - 1)}`]: { $exists: false },
      },
      { $push: { replies: reply }, $set: { updatedAt: reply.createdAt } },
      { returnDocument: 'after' },
    ),
  setStatus: (teamId, projectId, id, status, userId, now) =>
    deliverableComments().findOneAndUpdate(
      { _id: id, teamId, projectId },
      {
        $set: {
          status,
          resolvedBy: status === 'resolved' ? userId : null,
          resolvedAt: status === 'resolved' ? now : null,
          updatedAt: now,
        },
      },
      { returnDocument: 'after' },
    ),
}

/** A deleted deliverable takes its comments with it. */
export async function removeDeliverableComments(
  teamId: string,
  projectId: string,
  deliverableId: string,
) {
  await deliverableComments().deleteMany({ teamId, projectId, deliverableId })
}

/** A deleted project takes every comment of its deliverables with it. */
export async function removeProjectComments(teamId: string, projectId: string) {
  await deliverableComments().deleteMany({ teamId, projectId })
}
