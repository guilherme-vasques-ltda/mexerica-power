// Original clean-room implementation for Mexerica (MEP-898).
import clsx from 'clsx'
import { CornerDownLeft, MessageSquareText, Paperclip } from 'lucide-react'

import { relativeTimeFromNow } from '../../components/agent/panel/textUtils'
import { GroupLabel } from '../../components/session-search/searchResultParts'
import { t } from '../../i18n'
import { linkClickMode } from '../../lib/linkClickMode'
import { isMac } from '../../lib/platform'

import { splitHighlightedSegments } from './safeHighlight'

import type { HighlightRange, MessageSearchHit } from '../../../shared/mexerica/message-search'

function SafeHighlight({
  text,
  ranges,
  fallbackQuery,
}: {
  text: string
  ranges?: readonly HighlightRange[]
  fallbackQuery?: string
}) {
  const segments = splitHighlightedSegments(text, ranges, fallbackQuery)

  return (
    <>
      {segments.map((segment, index) =>
        segment.highlighted ? (
          <mark key={index} className="rounded-sm bg-state-selected text-main">
            {segment.text}
          </mark>
        ) : (
          segment.text
        ),
      )}
    </>
  )
}

export function MessageSearchResults({
  listId,
  hits,
  first,
  selectedIndex,
  query,
  loadingMore,
  hasMore,
  indexingPending,
  onSelect,
  onOpen,
  onLoadMore,
}: {
  listId: string
  hits: readonly MessageSearchHit[]
  first: number
  selectedIndex: number
  query: string
  loadingMore: boolean
  hasMore: boolean
  indexingPending: boolean
  onSelect: (at: number) => void
  onOpen: (hit: MessageSearchHit, at: number, beside: boolean) => void
  onLoadMore: () => void
}) {
  if (hits.length === 0 && !indexingPending) return null

  return (
    <>
      <div className="flex items-center justify-between pr-2">
        <GroupLabel text={t('Messages')} />
        {indexingPending && (
          <span className="text-[11px] text-tertiary">{t('Indexing older messages…')}</span>
        )}
      </div>
      {hits.map((hit, index) => {
        const at = first + index
        const selected = at === selectedIndex
        const title = hit.conversationTitle || t('Untitled task')
        const attachmentName =
          hit.matchSource === 'attachment' ? hit.attachment?.fileName : undefined
        const page = hit.attachment?.page
        const time = relativeTimeFromNow(hit.createdAt)
        const meta = hit.senderName ? `${hit.senderName} · ${time}` : time

        return (
          <div
            key={`${hit.sessionId}:${hit.messageId}`}
            id={`${listId}-${String(at)}`}
            role="option"
            aria-selected={selected}
            onMouseMove={() => onSelect(at)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              const mode = linkClickMode(event, isMac)

              if (mode) onOpen(hit, at, mode === 'beside')
            }}
            className={clsx(
              'flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5',
              selected ? 'bg-state-selected' : 'hover:bg-state-hover',
            )}
          >
            <span className="flex size-6 shrink-0 items-center justify-center text-tertiary">
              {hit.matchSource === 'attachment' ? (
                <Paperclip size={16} strokeWidth={1.8} aria-hidden />
              ) : (
                <MessageSquareText size={16} strokeWidth={1.8} aria-hidden />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 truncate text-[14px] text-main">
                <span className="truncate">{title}</span>
                {attachmentName && (
                  <span className="shrink-0 truncate rounded bg-surface-muted px-1.5 py-0.5 text-[11px] text-secondary">
                    {t('Message match in {file}', { file: attachmentName })}
                  </span>
                )}
                {hit.attachment?.inside && (
                  <span className="truncate text-[11px] text-secondary">
                    {hit.attachment.inside}
                  </span>
                )}
                {page && (
                  <span className="shrink-0 text-[11px] text-secondary">
                    {t('Page {page}', { page: String(page) })}
                  </span>
                )}
              </div>
              {page && hit.attachment?.missingPages?.length ? (
                <div className="mt-0.5 text-xs text-secondary">
                  {t('Could not read these pages: {pages}', {
                    pages: hit.attachment.missingPages.join(', '),
                  })}
                </div>
              ) : null}
              {hit.snippet && (
                <div className="mt-0.5 truncate text-xs text-secondary">
                  <SafeHighlight
                    text={hit.snippet}
                    ranges={hit.matchRanges}
                    fallbackQuery={query}
                  />
                </div>
              )}
            </div>
            {selected ? (
              <span className="flex shrink-0 items-center gap-1.5 text-xs text-secondary">
                {page ? t('Open PDF') : t('Open')}
                <CornerDownLeft size={14} />
              </span>
            ) : (
              <span className="shrink-0 truncate text-xs text-tertiary">{meta}</span>
            )}
          </div>
        )
      })}
      {hasMore && (
        <button
          type="button"
          className="mb-2 w-full py-1.5 text-xs text-secondary hover:text-main disabled:opacity-50"
          disabled={loadingMore}
          onClick={onLoadMore}
        >
          {loadingMore ? t('Loading…') : t('Load more')}
        </button>
      )}
    </>
  )
}
