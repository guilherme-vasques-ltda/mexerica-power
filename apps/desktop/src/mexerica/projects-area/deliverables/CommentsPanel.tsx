// The comments panel of a deliverable (MEP-1306): beside the text, never in a window. Each comment
// shows the passage it holds, its replies and, for who may comment, reply, resolve and reopen.
import { Check, MessageSquarePlus, RotateCcw } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { CommentComposer as Composer } from './CommentComposer'

import type { CommentAnchor } from '../../../../../../packages/comment-anchor/src/anchor.ts'
import type { DeliverableComment } from './comments'
import type { DeliverableSource } from './contract'
import type { ReactNode } from 'react'

type CommentFilter = 'open' | 'resolved' | 'all'

const FILTERS: CommentFilter[] = ['open', 'resolved', 'all']

const filterLabel = (filter: CommentFilter, count: number) =>
  filter === 'open'
    ? t('Open ({count})|comments', { count: String(count) })
    : filter === 'resolved'
      ? t('Resolved ({count})|comments', { count: String(count) })
      : t('All ({count})|comments', { count: String(count) })

const visibleComments = (items: readonly DeliverableComment[], filter: CommentFilter) =>
  filter === 'all' ? [...items] : items.filter((item) => item.status === filter)

const Quote = ({ text, detached }: { text: string; detached: boolean }) => (
  <blockquote
    className={`line-clamp-3 border-s-2 ps-2 text-[12px] ${detached ? 'border-line-control text-tertiary line-through' : 'border-action-primary text-secondary'}`}
  >
    {text}
  </blockquote>
)

function Thread({
  comment,
  shown,
  failed,
  active,
  canComment,
  busy,
  action,
  nameOf,
  whenOf,
  onFocus,
  onReply,
  onStatus,
}: {
  comment: DeliverableComment
  /** Whether the filter shows it; a reply being written keeps it on screen. */
  shown: boolean
  /** The last read failed: only the reply being written stays, nothing from the server. */
  failed: boolean
  active: boolean
  canComment: boolean
  busy: boolean
  action?: ReactNode
  nameOf: (author: DeliverableSource) => string
  whenOf: (iso: string) => string
  onFocus: () => void
  onReply: (body: string) => Promise<unknown>
  onStatus: (status: 'open' | 'resolved') => void
}) {
  const [replying, setReplying] = useState(false)
  const resolved = comment.status === 'resolved'

  if (!replying && (failed || !shown)) return null

  return (
    <li
      aria-label={t('Comment {number}', { number: String(comment.number) })}
      className={`space-y-2 rounded-xl border bg-surface-raised p-3 ${active ? 'border-action-primary' : 'border-line-control/60'}`}
    >
      {!failed && (
        <>
          <button
            type="button"
            className="block w-full text-start"
            onClick={onFocus}
            aria-label={t('Show the passage of comment {number}', {
              number: String(comment.number),
            })}
          >
            <Quote text={comment.anchor.quote} detached={comment.detached} />
          </button>
          {comment.detached && (
            <p className="text-[11.5px] text-tertiary">
              {t('This passage is no longer in the text.')}
            </p>
          )}
          <div className="space-y-1">
            <p className="text-[11.5px] text-tertiary">
              {nameOf(comment.author)} · {whenOf(comment.createdAt)}
              {resolved && <> · {t('Resolved|comment')}</>}
            </p>
            <p className="whitespace-pre-wrap break-words text-[12.5px] text-main">
              {comment.body}
            </p>
          </div>
          {comment.replies.length > 0 && (
            <ul className="space-y-2 border-s border-line-control/60 ps-3">
              {comment.replies.map((reply) => (
                <li key={reply.id} className="space-y-0.5">
                  <p className="text-[11.5px] text-tertiary">
                    {nameOf(reply.author)} · {whenOf(reply.createdAt)}
                  </p>
                  <p className="whitespace-pre-wrap break-words text-[12.5px] text-main">
                    {reply.body}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {canComment &&
        (replying ? (
          <Composer
            label={t('Write a reply')}
            action={t('Reply')}
            busy={busy}
            onSubmit={(body) => onReply(body).then(() => setReplying(false))}
            onCancel={() => setReplying(false)}
          />
        ) : (
          <div className="flex flex-wrap justify-end gap-1.5">
            {action}
            <Button size="xs" variant="ghost" disabled={busy} onClick={() => setReplying(true)}>
              {t('Reply')}
            </Button>
            {resolved ? (
              <Button size="xs" variant="ghost" disabled={busy} onClick={() => onStatus('open')}>
                <RotateCcw className="size-3.5" aria-hidden />
                {t('Reopen')}
              </Button>
            ) : (
              <Button
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={() => onStatus('resolved')}
              >
                <Check className="size-3.5" aria-hidden />
                {t('Resolve')}
              </Button>
            )}
          </div>
        ))}
    </li>
  )
}

/** The panel: filters, the new comment for the selected passage and the comments. */
export function CommentsPanel({
  items,
  loading,
  failed,
  onRetry,
  canComment,
  busy,
  pending,
  activeId,
  sendAction,
  actionFor,
  nameOf,
  whenOf,
  onCreate,
  onCancelPending,
  onFocus,
  onReply,
  onStatus,
}: {
  items: readonly DeliverableComment[]
  loading: boolean
  failed: boolean
  onRetry: () => void
  canComment: boolean
  busy: boolean
  pending: CommentAnchor | null
  activeId: string | null
  sendAction?: ReactNode
  actionFor?: (comment: DeliverableComment) => ReactNode
  nameOf: (author: DeliverableSource) => string
  whenOf: (iso: string) => string
  onCreate: (body: string) => Promise<unknown>
  onCancelPending: () => void
  onFocus: (comment: DeliverableComment) => void
  onReply: (comment: DeliverableComment, body: string) => Promise<unknown>
  onStatus: (comment: DeliverableComment, status: 'open' | 'resolved') => void
}) {
  const [filter, setFilter] = useState<CommentFilter>('open')
  const shown = visibleComments(items, filter)
  const counts = {
    open: visibleComments(items, 'open').length,
    resolved: visibleComments(items, 'resolved').length,
    all: items.length,
  }

  return (
    <aside
      aria-label={t('Comments')}
      className="w-full space-y-3 @[52rem]:sticky @[52rem]:top-0 @[52rem]:w-[300px] @[52rem]:shrink-0"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[14px] font-semibold text-main">{t('Comments')}</h2>
        {sendAction}
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label={t('Show comments')}>
        {FILTERS.map((value) => (
          <Button
            key={value}
            size="xs"
            variant={filter === value ? 'secondary' : 'ghost'}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {filterLabel(value, counts[value])}
          </Button>
        ))}
      </div>
      {canComment &&
        (pending ? (
          <div className="space-y-2 rounded-xl border border-action-primary bg-surface-raised p-3">
            <Quote text={pending.quote} detached={false} />
            <Composer
              label={t('Write a comment')}
              action={t('Comment|verb')}
              busy={busy}
              onSubmit={onCreate}
              onCancel={onCancelPending}
            />
          </div>
        ) : (
          <p className="flex items-center gap-1.5 text-[12px] text-tertiary">
            <MessageSquarePlus className="size-3.5 shrink-0" aria-hidden />
            {t('Select a passage of the text to comment on it.')}
          </p>
        ))}
      {!canComment && !loading && !failed && (
        <p className="text-[12px] text-tertiary">
          {t('You can read the comments but not add them.')}
        </p>
      )}
      {loading ? (
        <div role="status" className="animate-pulse space-y-2 motion-reduce:animate-none">
          <span className="sr-only">{t('Loading…')}</span>
          <div className="h-16 rounded-xl bg-surface-muted" />
          <div className="h-16 rounded-xl bg-surface-muted" />
        </div>
      ) : (
        <>
          {failed ? (
            <div role="alert" className="space-y-2">
              <p className="text-[12.5px] text-secondary">{t('Could not load the comments.')}</p>
              <Button size="xs" variant="secondary" onClick={onRetry}>
                <RotateCcw className="size-3.5" aria-hidden />
                {t('Try again')}
              </Button>
            </div>
          ) : shown.length === 0 ? (
            <p className="text-[12.5px] text-secondary">
              {filter === 'open'
                ? t('No open comments.')
                : filter === 'resolved'
                  ? t('No resolved comments.')
                  : t('No comments yet.')}
            </p>
          ) : null}
          <ul className="space-y-2">
            {items.map((comment) => (
              <Thread
                key={comment.id}
                comment={comment}
                shown={shown.includes(comment)}
                failed={failed}
                active={comment.id === activeId}
                canComment={canComment}
                busy={busy}
                action={actionFor?.(comment)}
                nameOf={nameOf}
                whenOf={whenOf}
                onFocus={() => onFocus(comment)}
                onReply={(body) => onReply(comment, body)}
                onStatus={(status) => onStatus(comment, status)}
              />
            ))}
          </ul>
        </>
      )}
    </aside>
  )
}
