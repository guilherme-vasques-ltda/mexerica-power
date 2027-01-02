// Original clean-room implementation for Mexerica (MEP-898).
import { trackOpened } from '../../components/session-search/searchResultMeta'
import { ResultSkeleton } from '../../components/session-search/searchResultParts'
import { t } from '../../i18n'

import { openMessageHit } from './extraSearchOpen'
import { InboxResults } from './InboxResults'
import { openInboxQuestion } from './inboxSearch'
import { MessageSearchResults } from './MessageSearchResults'
import { UnreadFiles } from './SearchInFilesOption'

import type { InboxQuestion } from '../../views/inbox/inboxItems'
import type { MessageSearchHit } from '../../../shared/mexerica/message-search'

export function UnifiedSearchExtras({
  listId,
  teamId,
  query,
  firstIndex,
  selectedIndex,
  inbox,
  messages,
  onSelect,
  onOpen,
  onCommand,
}: {
  listId: string
  teamId: string
  query: string
  firstIndex: number
  selectedIndex: number
  inbox: InboxQuestion[]
  messages: {
    hits: MessageSearchHit[]
    loadingMore: boolean
    hasMore: boolean
    indexingPending: boolean
    unread: string[]
    loadMore: () => Promise<void>
  }
  onSelect: (at: number) => void
  onOpen: (sessionId: string, beside: boolean) => void
  onCommand: (id: string) => void
}) {
  return (
    <>
      <InboxResults
        listId={listId}
        questions={inbox}
        first={firstIndex}
        selectedIndex={selectedIndex}
        query={query}
        onSelect={onSelect}
        onOpen={(question, at) => {
          trackOpened('inbox', at, 'mouse', query)
          openInboxQuestion(teamId, question, onCommand)
        }}
      />
      <MessageSearchResults
        listId={listId}
        hits={messages.hits}
        first={firstIndex + inbox.length}
        selectedIndex={selectedIndex}
        query={query}
        loadingMore={messages.loadingMore}
        hasMore={messages.hasMore}
        indexingPending={messages.indexingPending}
        onSelect={onSelect}
        onOpen={(hit, at, beside) => openMessageHit({ hit, at, beside, query, onOpen })}
        onLoadMore={() => void messages.loadMore()}
      />
      <UnreadFiles names={messages.unread} />
    </>
  )
}

function emptyStatusText(recent: boolean, mode: 'sessions' | 'people', all: boolean): string {
  if (recent) return t('Bots and tasks you open will appear here. Type to search your team.')
  if (mode === 'people') return t('No people found. Try another name or email.')
  if (!all) return t('No results')

  return t('No Bots or tasks found. Try another search or clear the person filter.')
}

export function SearchResultsFooter({
  busy,
  messagesLoading,
  messageRetry,
  error,
  recent,
  mode,
  resultCount,
  count,
  hasMore,
  loadingMore,
  incomplete = false,
  oneSource = false,
  onRetry,
  onLoadMore,
}: {
  busy: boolean
  messagesLoading: boolean
  messageRetry?: () => void
  error: boolean
  recent: boolean
  mode: 'sessions' | 'people'
  resultCount: number
  count: number
  hasMore: boolean
  loadingMore: boolean
  /** Something was not searched, so an empty list is not "nothing found". */
  incomplete?: boolean
  oneSource?: boolean
  onRetry: () => void
  onLoadMore: () => void
}) {
  return (
    <>
      {(busy || (messagesLoading && resultCount === 0)) && <ResultSkeleton />}
      <div role="status" className="px-4 text-sm text-secondary">
        {busy && <span className="sr-only">{t('Searching…')}</span>}
        {!busy &&
          !messagesLoading &&
          !error &&
          !messageRetry &&
          !incomplete &&
          resultCount === 0 && <p className="py-5">{emptyStatusText(recent, mode, !oneSource)}</p>}
        {!busy && messageRetry && (
          <p className="py-3">
            {t('Messages')} · {t('Some results could not be loaded.')}{' '}
            <button
              type="button"
              data-message-retry=""
              className="rounded text-main underline focus-visible:ring-2 focus-visible:ring-line-focus"
              onClick={messageRetry}
            >
              {t('Retry')}
            </button>
          </p>
        )}
        {!busy && error && (
          <p className="py-4">
            {t('Some results could not be loaded.')}{' '}
            <button className="text-main underline" onClick={onRetry}>
              {t('Retry')}
            </button>
          </p>
        )}
      </div>
      {!busy && hasMore && !oneSource && (
        <button
          className="mb-3 w-full py-2 text-xs text-secondary hover:text-main disabled:opacity-50"
          disabled={loadingMore}
          onClick={onLoadMore}
        >
          {loadingMore ? t('Loading…') : t('Load more Bots and tasks')}
        </button>
      )}
      {!busy && mode === 'people' && count > 0 && (
        <p className="px-4 pb-3 text-xs text-secondary">
          {t('Choose a teammate, then search within their Bots and tasks.')}
        </p>
      )}
    </>
  )
}
