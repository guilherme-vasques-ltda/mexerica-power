// Comments and reactions of an issue inside the link. Only the person's own are changed.
import { AppError } from '@/lib/errors'

import {
  COMMENT_QUERY,
  CREATE_COMMENT_MUTATION,
  CREATE_REACTION_MUTATION,
  DELETE_REACTION_MUTATION,
  UPDATE_COMMENT_MUTATION,
} from './comment-queries'
import { once, refused } from './once'
import { openLinked } from './open'
import { scopedIssue } from './read'
import { issueNotFound } from './session'

import type { CommentInput, ReactionInput } from './input'
import type { LinkPlace } from './link'
import type { LinearSession } from './session'
import type { IssueScope } from './store'
import type { LinearFetch } from '../linear/api'
import type { Owner } from '../linear/connections'

type Reaction = { id: string; emoji: string; user: { id: string; name: string } | null }
type Comment = Record<string, unknown> & { reactions: Reaction[] }
type Found = Comment & { user: { id: string } | null; issue?: { id: string } | null }

const WRITE = { write: true }
const notTheirs = () =>
  new AppError(403, 'forbidden', 'Only your own comments and reactions can be changed')

async function lookUp(session: LinearSession, commentId: string) {
  const data = await session.read<{ viewer: { id: string }; comment: Found | null }>(
    COMMENT_QUERY,
    { id: commentId },
  )

  return { viewerId: data.viewer.id, comment: data.comment }
}

/** A comment of that issue, with who is asking; one of another issue is not found. */
async function commentOf(
  session: LinearSession,
  scope: IssueScope,
  issueId: string,
  commentId: string,
) {
  await scopedIssue(session, scope, issueId)
  const { viewerId, comment } = await lookUp(session, commentId)

  if (!comment || comment.issue?.id !== issueId) throw issueNotFound()

  return { viewerId, comment }
}

const view = ({ issue: _, ...comment }: Found | (Comment & { issue?: unknown })) => comment

export async function createComment(
  owner: Owner,
  place: LinkPlace,
  issueId: string,
  input: CommentInput,
  fetch?: LinearFetch,
) {
  return openLinked(
    owner,
    place,
    fetch,
    async (session, scope) => {
      if (input.parentId) await commentOf(session, scope, issueId, input.parentId)
      else await scopedIssue(session, scope, issueId)
      const comment = await once<Found>(
        async () => {
          const data = await session.send<{ commentCreate: { comment: Found | null } }>(
            CREATE_COMMENT_MUTATION,
            { input: { ...input, issueId } },
          )

          if (!data.commentCreate.comment) throw refused()

          return data.commentCreate.comment
        },
        async () => {
          const found = (await lookUp(session, input.id)).comment

          if (found && found.issue?.id !== issueId)
            throw new AppError(409, 'linear_conflict', 'Linear already has an item like this')

          return found
        },
      )

      return { comment: view(comment) }
    },
    WRITE,
  )
}

export async function updateComment(
  owner: Owner,
  place: LinkPlace,
  ids: { issueId: string; commentId: string },
  body: string,
  fetch?: LinearFetch,
) {
  return openLinked(
    owner,
    place,
    fetch,
    async (session, scope) => {
      const found = await commentOf(session, scope, ids.issueId, ids.commentId)

      if (found.comment.user?.id !== found.viewerId) throw notTheirs()
      const data = await session.send<{ commentUpdate: { comment: Comment | null } }>(
        UPDATE_COMMENT_MUTATION,
        { id: ids.commentId, input: { body } },
      )

      if (!data.commentUpdate.comment) throw refused()

      return { comment: view(data.commentUpdate.comment) }
    },
    WRITE,
  )
}

export async function addReaction(
  owner: Owner,
  place: LinkPlace,
  ids: { issueId: string; commentId: string },
  input: ReactionInput,
  fetch?: LinearFetch,
) {
  return openLinked(
    owner,
    place,
    fetch,
    async (session, scope) => {
      const { viewerId, comment } = await commentOf(session, scope, ids.issueId, ids.commentId)
      const mine = (reactions: Reaction[]) =>
        reactions.find(
          (each) =>
            each.user?.id === viewerId && (each.id === input.id || each.emoji === input.emoji),
        )
      const reaction =
        mine(comment.reactions) ??
        (await once<Reaction>(
          async () => {
            const data = await session.send<{ reactionCreate: { reaction: Reaction | null } }>(
              CREATE_REACTION_MUTATION,
              { input: { ...input, commentId: ids.commentId } },
            )

            if (!data.reactionCreate.reaction) throw refused()

            return data.reactionCreate.reaction
          },
          async () => mine((await lookUp(session, ids.commentId)).comment?.reactions ?? []) ?? null,
        ))

      return { reaction }
    },
    WRITE,
  )
}

/** Removing one that is already gone succeeds, so the request can be sent again. */
export async function removeReaction(
  owner: Owner,
  place: LinkPlace,
  ids: { issueId: string; commentId: string; reactionId: string },
  fetch?: LinearFetch,
) {
  await openLinked(
    owner,
    place,
    fetch,
    async (session, scope) => {
      const { viewerId, comment } = await commentOf(session, scope, ids.issueId, ids.commentId)
      const reaction = comment.reactions.find((each) => each.id === ids.reactionId)

      if (!reaction) return
      if (reaction.user?.id !== viewerId) throw notTheirs()
      await session.send(DELETE_REACTION_MUTATION, { id: reaction.id })
    },
    WRITE,
  )
}
