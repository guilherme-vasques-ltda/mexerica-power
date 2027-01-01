// A deliverable's text with its comments (MEP-1306): selecting a passage starts a comment, the
// passages that have one are highlighted, and the panel beside the text holds the conversation.
import { useMutation, useQuery } from '@tanstack/react-query'
import { Send } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import './comments.css'

import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { useTeamMembers } from '../../../lib/bindingAccess'
import { queryClient } from '../../../lib/query/client'
import { useTeamConversations } from '../useTeamConversations'

import { isDeliverableForbidden, isDeliverableMissing } from './client'
import { anchorOfSelection, rangeOfAnchor } from './commentRanges'
import { createComment, replyToComment, sendCommentsToBot, setCommentStatus } from './comments'
import { CommentsPanel } from './CommentsPanel'
import { CommentCorrection } from './CorrectionParts'
import { DeliverableBody } from './DeliverableParts'
import { authorName, commentDateLabel } from './labels'
import { deliverableCommentsQuery, deliverableKeys } from './queries'
import { conversationCanAskDeliverables, sendFailure } from './summary'

import type { CommentAnchor } from '../../../../../../packages/comment-anchor/src/anchor.ts'
import type { DeliverableComment } from './comments'
import type { CommentStatus, Deliverable } from './contract'

const ALL = 'deliverable-comment'
const ACTIVE = 'deliverable-comment-active'

const highlights = () =>
  typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight === 'function'
    ? CSS.highlights
    : null

/** Sends the open comments to the conversation the deliverable came from, when its Bot can act;
 *  only who may comment sees it. */
function SendToBot({ teamId, item, open }: { teamId: string; item: Deliverable; open: number }) {
  const sessionId = item.source.sessionId
  const sessions = useTeamConversations(teamId, Boolean(sessionId))
  const [sending, setSending] = useState(false)
  const conversation = sessions?.find((row) => row.sessionId === sessionId)

  if (!sessionId || !conversationCanAskDeliverables(conversation, item.projectId)) return null
  const send = () => {
    if (sending) return
    setSending(true)
    sendCommentsToBot(teamId, sessionId, item.id, open)
      .then(
        () => toast.success(t('Open comments sent to the Bot.')),
        (error: unknown) => {
          const title = sendFailure(error, t('Could not send the comments. Try again.'))

          toast.apiError(title, error, { fallback: '' })
        },
      )
      .finally(() => setSending(false))
  }

  return (
    <Button size="xs" variant="secondary" disabled={open === 0 || sending} onClick={send}>
      <Send className="size-3.5" aria-hidden />
      {sending ? t('Sending…') : t('Send to Bot')}
    </Button>
  )
}

export function DeliverableComments({ teamId, item }: { teamId: string; item: Deliverable }) {
  const userId = useCurrentUser()?.id ?? ''
  const members = useTeamMembers(teamId)
  const key = deliverableKeys.comments(teamId, userId, item.projectId, item.id)
  const query = useQuery(
    {
      ...deliverableCommentsQuery(teamId, userId, item.projectId, item.id),
      enabled: Boolean(userId),
    },
    queryClient,
  )
  const textRef = useRef<HTMLDivElement>(null)
  const [pending, setPending] = useState<CommentAnchor | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const items = useMemo(() => query.data?.items ?? [], [query.data])
  const canComment = query.data?.canComment === true
  const open = useMemo(() => items.filter((comment) => comment.status === 'open'), [items])

  const fail = (title: string) => (error: unknown) => {
    if (isDeliverableForbidden(error)) toast.error(t('You cannot comment on this deliverable.'))
    else if (isDeliverableMissing(error)) toast.error(t('This comment is no longer available.'))
    else toast.apiError(title, error)
    void queryClient.invalidateQueries({ queryKey: key })
  }
  const keep = (saved: DeliverableComment) => {
    queryClient.setQueryData(key, (old: typeof query.data) =>
      old
        ? {
            ...old,
            items: old.items.some((row) => row.id === saved.id)
              ? old.items.map((row) => (row.id === saved.id ? saved : row))
              : [...old.items, saved],
          }
        : old,
    )
  }
  const create = useMutation(
    {
      mutationFn: (input: { anchor: CommentAnchor; body: string }) =>
        createComment(teamId, item.projectId, item.id, input.anchor, input.body),
      onSuccess: (saved) => {
        keep(saved)
        setPending(null)
        setActiveId(saved.id)
      },
      onError: fail(t('Could not add the comment')),
    },
    queryClient,
  )
  const reply = useMutation(
    {
      mutationFn: (input: { comment: DeliverableComment; body: string }) =>
        replyToComment(teamId, item.projectId, item.id, input.comment.id, input.body),
      onSuccess: keep,
      onError: fail(t('Could not send the reply')),
    },
    queryClient,
  )
  const status = useMutation(
    {
      mutationFn: (input: { comment: DeliverableComment; status: CommentStatus }) =>
        setCommentStatus(teamId, item.projectId, item.id, input.comment.id, input.status),
      onSuccess: keep,
      onError: fail(t('Could not change the comment')),
    },
    queryClient,
  )
  const busy = create.isPending || reply.isPending || status.isPending

  useEffect(() => {
    const root = textRef.current
    const registry = highlights()

    if (!root || !registry) return
    const ranges = open.flatMap((comment) => {
      const range = rangeOfAnchor(root, comment.anchor)

      return range ? [{ id: comment.id, range }] : []
    })
    const pendingRange = pending ? rangeOfAnchor(root, pending) : null

    registry.set(ALL, new Highlight(...ranges.map((row) => row.range)))
    registry.set(
      ACTIVE,
      new Highlight(
        ...ranges.filter((row) => row.id === activeId).map((row) => row.range),
        ...(pendingRange ? [pendingRange] : []),
      ),
    )

    return () => {
      registry.delete(ALL)
      registry.delete(ACTIVE)
    }
  }, [open, pending, activeId, item.content])

  const capture = () => {
    const root = textRef.current
    const selection = root?.ownerDocument.getSelection()

    if (!root || !canComment || !selection || selection.rangeCount === 0) return
    const anchor = anchorOfSelection(root, selection.getRangeAt(0))

    if (anchor) setPending(anchor)
  }
  const focus = (comment: DeliverableComment) => {
    setActiveId(comment.id)
    const root = textRef.current
    const range = root ? rangeOfAnchor(root, comment.anchor) : null
    const target = range?.startContainer.parentElement

    target?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  }

  return (
    <div className="@container">
      <div className="flex flex-col gap-6 @[52rem]:flex-row @[52rem]:items-start">
        <div ref={textRef} className="min-w-0 flex-1" onMouseUp={capture} onKeyUp={capture}>
          <DeliverableBody teamId={teamId} item={item} />
        </div>
        <CommentsPanel
          items={items}
          loading={query.isLoading}
          failed={query.isError}
          onRetry={() => void query.refetch()}
          canComment={canComment}
          busy={busy}
          pending={pending}
          activeId={activeId}
          sendAction={canComment && <SendToBot teamId={teamId} item={item} open={open.length} />}
          actionFor={(comment) => (
            <CommentCorrection teamId={teamId} item={item} comment={comment} />
          )}
          nameOf={(author) => authorName(author, userId, members)}
          whenOf={commentDateLabel}
          onCreate={(body) =>
            pending ? create.mutateAsync({ anchor: pending, body }) : Promise.resolve()
          }
          onCancelPending={() => setPending(null)}
          onFocus={focus}
          onReply={(comment, body) => reply.mutateAsync({ comment, body })}
          onStatus={(comment, next) => status.mutate({ comment, status: next })}
        />
      </div>
    </div>
  )
}

/** The deliverable's text: with comments when the server has them and the deliverable is formatted
 *  text, the plain reader otherwise. */
export function DeliverableText({
  teamId,
  item,
  comments,
}: {
  teamId: string
  item: Deliverable
  comments: boolean
}) {
  return comments && item.kind !== 'file' ? (
    <DeliverableComments teamId={teamId} item={item} />
  ) : (
    <DeliverableBody teamId={teamId} item={item} />
  )
}
