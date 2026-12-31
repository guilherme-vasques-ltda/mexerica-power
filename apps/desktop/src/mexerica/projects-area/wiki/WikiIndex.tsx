// The left side of the book: the project, the search box, the page tree and what changed.
import { Clock, Search, X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'
import { BindGithubDialog } from '../../../views/BindGithubDialog'

import { searchBook } from './book'
import { formatMoment } from './when'
import { WikiBookHeader } from './WikiBookHeader'
import { WikiTree } from './WikiTree'

import type { WikiBlock, WikiPage } from '../../../../shared/mexerica/project-wiki.ts'
import type { TreeView } from './WikiTree'
import type { KeyboardEvent } from 'react'

const SPLIT = '\u0000'

function withStrong(text: string, strong: string) {
  const [before, after] = text.split(SPLIT)

  return (
    <>
      {before}
      <b className="font-semibold break-words text-primary">{strong}</b>
      {after}
    </>
  )
}

export function WikiIndex({
  teamId,
  projectName,
  pages,
  blocks,
  view,
  currentPageId,
  notesCount,
  updatedAt,
  closedRepos,
  writingFrom,
  onOpenPage,
  onOpenHome,
  onOpenNotes,
  onOpenChanges,
  onBack,
  onGithubBound,
}: {
  teamId: string
  projectName?: string
  pages: WikiPage[]
  blocks: WikiBlock[]
  view: TreeView | 'first'
  currentPageId?: string
  notesCount: number
  updatedAt?: string
  closedRepos: string[]
  writingFrom?: number
  onOpenPage: (pageId: string) => void
  onOpenHome: () => void
  onOpenNotes: () => void
  onOpenChanges: () => void
  onBack: () => void
  onGithubBound: () => void
}) {
  const [query, setQuery] = useState('')
  const [bindOpen, setBindOpen] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const resultsRef = useRef<HTMLDivElement>(null)
  const trimmed = query.trim()
  const hits = useMemo(
    () => (trimmed ? searchBook(pages, blocks, trimmed) : []),
    [pages, blocks, trimmed],
  )
  const clear = () => {
    setQuery('')
    input.current?.focus()
  }
  const openHit = (pageId: string) => {
    setQuery('')
    onOpenPage(pageId)
  }

  const moveHit = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const buttons = Array.from(
      resultsRef.current?.querySelectorAll<HTMLElement>('[data-wiki-hit]') ?? [],
    )
    const at = buttons.indexOf(event.target as HTMLElement)

    if (at < 0 || buttons.length === 0) return
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : Math.max(0, Math.min(buttons.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))

    buttons[next]?.focus()
    event.preventDefault()
  }

  return (
    <nav aria-label={t('Wiki index')} className="flex min-h-0 flex-col pe-1 pb-2 ps-3 pt-1">
      <WikiBookHeader projectName={projectName} onBack={onBack} />
      <label className="mx-2 mt-1 mb-2 flex h-[34px] flex-none items-center gap-2 rounded-lg bg-surface-sunken ps-2.5 pe-1 text-tertiary focus-within:ring-2 focus-within:ring-line-focus">
        <Search aria-hidden className="size-4 shrink-0" />
        <span className="sr-only">{t('Search the Wiki')}</span>
        <input
          ref={input}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && trimmed && hits[0]) {
              event.preventDefault()
              openHit(hits[0].page.id)
            } else if (event.key === 'ArrowDown') {
              const first =
                resultsRef.current?.querySelector<HTMLElement>('[data-wiki-hit]') ??
                document
                  .getElementById('wiki-index-tree')
                  ?.querySelector<HTMLElement>('[role="treeitem"]')

              if (first) {
                first.focus()
                event.preventDefault()
              }
            }
          }}
          placeholder={t('Search the Wiki')}
          aria-label={t('Search the Wiki')}
          autoComplete="off"
          className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-primary outline-none placeholder:text-tertiary"
        />
        {query && (
          <IconButton
            label={t('Clear search|wiki')}
            size="sm"
            icon={<X aria-hidden />}
            className="size-[26px]"
            onClick={clear}
          />
        )}
      </label>
      <div id="wiki-index-tree" className="flex min-h-0 flex-1 flex-col">
        {trimmed ? (
          <div
            ref={resultsRef}
            onKeyDown={moveHit}
            className="scrollbar-thin min-h-0 overflow-y-auto pe-2 pb-4"
          >
            {hits.length > 0 ? (
              <>
                <p role="status" className="sr-only">
                  {hits.length === 1
                    ? t('1 page found')
                    : t('{count} pages found', { count: hits.length })}
                </p>
                <ul>
                  {hits.map((hit) => (
                    <li key={hit.page.id}>
                      <button
                        type="button"
                        data-wiki-hit={hit.page.id}
                        onClick={() => openHit(hit.page.id)}
                        className="block w-full rounded-lg p-2 text-start outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
                      >
                        <strong className="block text-[13px] font-semibold text-primary">
                          {hit.page.title}
                        </strong>
                        <small className="line-clamp-2 block text-[12px] text-secondary">
                          {hit.titleMatch || !hit.excerpt ? (
                            hit.page.about
                          ) : (
                            <>
                              {hit.excerpt.clippedStart ? '…' : ''}
                              {hit.excerpt.before}
                              <mark className="rounded-[3px] bg-state-selected text-inherit">
                                {hit.excerpt.match}
                              </mark>
                              {hit.excerpt.after}…
                            </>
                          )}
                        </small>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <div className="px-2 py-3">
                <p className="text-[12.5px] text-secondary">
                  {t('Nothing with “{query}” in this Wiki.', { query: trimmed })}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={clear}>
                    {t('Clear search|wiki')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <WikiTree
            pages={pages}
            view={view === 'first' ? 'home' : view}
            currentPageId={currentPageId}
            notesCount={notesCount}
            writingFrom={writingFrom}
            onOpenPage={onOpenPage}
            onOpenHome={onOpenHome}
            onOpenNotes={onOpenNotes}
          />
        )}
      </div>
      {writingFrom === undefined && updatedAt && view !== 'first' && (
        <button
          type="button"
          onClick={onOpenChanges}
          className="mx-2 flex items-center gap-2 rounded-lg p-2 text-start text-[12px] text-secondary outline-none hover:bg-state-hover hover:text-primary focus-visible:ring-1 focus-visible:ring-line-focus"
          title={t('What changed')}
        >
          <Clock aria-hidden className="size-4 shrink-0 text-tertiary" />
          <span>{t('Updated {when}|wiki', { when: formatMoment(updatedAt) })}</span>
        </button>
      )}
      {closedRepos.length > 0 && (
        <div className="mt-4 rounded-xl bg-surface-sunken p-3">
          <p className="mb-2 text-[12.5px] text-secondary">
            {closedRepos.length === 1
              ? withStrong(
                  t(
                    'Part of this book comes from {repo}, which is closed. Link GitHub to see what your account can open.',
                    { repo: SPLIT },
                  ),
                  closedRepos[0],
                )
              : withStrong(
                  t(
                    'Parts of this book come from {repos}, which are closed. Link GitHub to see what your account can open.',
                    { repos: SPLIT },
                  ),
                  closedRepos.join(', '),
                )}
          </p>
          <Button size="sm" variant="secondary" onClick={() => setBindOpen(true)}>
            {t('Link GitHub')}
          </Button>
        </div>
      )}
      <BindGithubDialog
        open={bindOpen}
        teamId={teamId}
        onClose={() => setBindOpen(false)}
        onBound={() => {
          onGithubBound()
        }}
      />
    </nav>
  )
}
