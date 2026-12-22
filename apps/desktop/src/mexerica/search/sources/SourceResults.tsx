import { BookOpen, Brain, File, FileText, Library, NotebookPen } from 'lucide-react'

import { GroupLabel } from '../../../components/session-search/searchResultParts'
import { SearchResultRow } from '../../../components/session-search/SearchResultRow'
import { t } from '../../../i18n'

import { sourceLabel } from './labels'

import type { LucideIcon } from 'lucide-react'
import type { SourceGroup, SourceItem, SourceKey, SourceSearch } from './types'

const ICONS: Record<SourceKey, LucideIcon> = {
  documents: FileText,
  wiki: Library,
  files: File,
  memories: Brain,
  skills: BookOpen,
  notes: NotebookPen,
}

const names = (keys: SourceKey[]) => keys.map(sourceLabel).join(', ')

/** The rows of each source that found something; `groups` already holds only the rows to list. */
export function SourceResults({
  listId,
  groups,
  first,
  selectedIndex,
  query,
  whole,
  onSelect,
  onOpen,
  onShowAll,
}: {
  listId: string
  groups: SourceGroup[]
  first: number
  selectedIndex: number
  query: string
  /** One source chosen, so its rows are all there are to show. */
  whole: boolean
  onSelect: (at: number) => void
  onOpen: (item: SourceItem, at: number) => void
  onShowAll: (key: SourceKey) => void
}) {
  let next = first

  return groups.map(({ key, found }) => {
    const start = next
    const Icon = ICONS[key]

    next += found.items.length
    if (!found.items.length) return null

    return (
      <div key={key} role="group" aria-label={sourceLabel(key)} className="space-y-0.5">
        <GroupLabel text={sourceLabel(key)} />
        {found.items.map((item, index) => {
          const at = start + index

          return (
            <SearchResultRow
              key={item.key}
              id={`${listId}-${String(at)}`}
              title={item.title}
              preview={item.preview}
              meta={item.meta}
              query={query}
              selected={at === selectedIndex}
              avatar={
                <span className="flex size-6 shrink-0 items-center justify-center text-tertiary">
                  <Icon size={16} strokeWidth={1.8} aria-hidden />
                </span>
              }
              action={key === 'files' ? t('Show in folder') : t('Open')}
              onSelect={() => onSelect(at)}
              onOpen={() => onOpen(item, at)}
            />
          )
        })}
        {found.more || found.count > found.items.length ? (
          <MoreLine shown={found.items.length} whole={whole} onShowAll={() => onShowAll(key)} />
        ) : null}
      </div>
    )
  })
}

function MoreLine({
  shown,
  whole,
  onShowAll,
}: {
  shown: number
  whole: boolean
  onShowAll: () => void
}) {
  if (whole)
    return (
      <p className="px-2.5 py-1.5 text-xs text-tertiary">
        {t('Only the first {count} are listed. Type more to narrow the search.', {
          count: shown,
        })}
      </p>
    )

  return (
    <button
      type="button"
      className="w-full py-1.5 text-xs text-secondary hover:text-main"
      onClick={onShowAll}
    >
      {t('Show all')}
    </button>
  )
}

/** What is still being searched, what did not answer and what was left out: never "nothing found". */
export function SourceNotices({ sources }: { sources: SourceSearch }) {
  const unseen = sources.groups.flatMap(({ found }) => found.unseen)

  if (!sources.pending.length && !sources.failed.length && !unseen.length) return null

  return (
    <div role="status" className="space-y-1 px-4 pb-3 text-xs text-tertiary">
      {sources.pending.length > 0 && (
        <p>{t('Still searching: {sources}', { sources: names(sources.pending) })}</p>
      )}
      {sources.failed.length > 0 && (
        <p className="text-secondary">
          {t('Did not answer, so not searched: {sources}', { sources: names(sources.failed) })}{' '}
          <button type="button" className="text-main underline" onClick={sources.retry}>
            {t('Retry')}
          </button>
        </p>
      )}
      {unseen.map((text) => (
        <p key={text}>{text}</p>
      ))}
    </div>
  )
}
