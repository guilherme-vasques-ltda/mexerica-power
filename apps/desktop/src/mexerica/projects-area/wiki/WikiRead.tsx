// The reading sheet: the bar with the chapter's wheel, the home or a page, and the scroll spy.
import { Fragment, useEffect, useRef, useState } from 'react'

import { t } from '../../../i18n'

import { ancestorsOf, blocksOfPage, chapterIndex, childrenOf } from './book'
import { whenOf } from './when'
import { WikiArticle } from './WikiArticle'
import { WikiBar } from './WikiBar'
import { Wheel } from './WikiGlyphs'
import { WikiHome } from './WikiHome'

import type {
  WikiAnswer,
  WikiBlock,
  WikiPage,
  WikiVersions,
} from '../../../../shared/mexerica/project-wiki.ts'
import type { ProjectNote, ServerProject } from '../../projects/contract'
import type { AreaTask } from '../model'
import type { SuggestionActions } from './WikiArticle'
import type { BlockEdit } from './WikiBlockView'

export function WikiRead({
  teamId,
  project,
  summary,
  view,
  page,
  partId,
  pages,
  blocks,
  wiki,
  versions,
  notes,
  tasks,
  editFor,
  suggestion,
  onOpenPage,
  onOpenMap,
  onOpenChanges,
  onOpenSettings,
  onAsk,
  onOpenConversation,
  onOpenTask,
  onOpenNote,
  onOpenNuphosLink,
  onCopyPage,
  onCopyPart,
  onStartEdit,
}: {
  teamId: string
  project: ServerProject
  summary?: string
  view: 'home' | 'page'
  page?: WikiPage
  /** The part an address names, shown first. */
  partId?: string
  pages: WikiPage[]
  blocks: WikiBlock[]
  wiki: WikiAnswer
  versions?: WikiVersions
  notes: ProjectNote[]
  tasks: AreaTask[]
  editFor?: (block: WikiBlock) => BlockEdit | undefined
  suggestion?: SuggestionActions
  onOpenPage: (pageId: string) => void
  onOpenMap: (pageId?: string) => void
  onOpenChanges: (pageId?: string) => void
  onOpenSettings: () => void
  onAsk?: () => void
  onOpenConversation: (sessionId: string) => void
  onOpenTask: (task: AreaTask) => void
  onOpenNote: (note?: ProjectNote) => void
  onOpenNuphosLink?: (href: string, beside?: boolean) => boolean
  onCopyPage?: () => void
  onCopyPart?: (block: WikiBlock) => void
  onStartEdit?: (block: WikiBlock) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const [activePart, setActivePart] = useState<string>()
  const pageId = page?.id
  const tocIds = (
    page
      ? blocksOfPage(blocks, page.id)
          .filter((block) => block.heading)
          .map((block) => block.id)
      : []
  ).join('|')

  useEffect(() => {
    const element = scroller.current

    if (element) element.scrollTop = 0
    if (partId) document.getElementById(`wiki-part-${partId}`)?.scrollIntoView?.({ block: 'start' })
  }, [pageId, partId, view])

  useEffect(() => {
    const element = scroller.current
    const ids = tocIds ? tocIds.split('|') : []

    if (!element || ids.length === 0) {
      setActivePart(undefined)

      return
    }
    setActivePart(ids[0])
    if (element.scrollHeight <= 0) return
    const update = () => {
      const threshold = element.getBoundingClientRect().top + 90
      let current = ids[0]

      for (const id of ids) {
        const part = document.getElementById(`wiki-part-${id}`)

        if (part && part.getBoundingClientRect().top <= threshold) current = id
      }
      if (
        element.scrollTop > 0 &&
        element.scrollTop + element.clientHeight >= element.scrollHeight - 4
      )
        current = ids[ids.length - 1]
      setActivePart(current)
    }

    element.addEventListener('scroll', update, { passive: true })
    update()

    return () => element.removeEventListener('scroll', update)
  }, [tocIds, pageId])

  const chapters = childrenOf(pages, null)
  const chapterAt = page ? chapterIndex(pages, page.id) : -1
  const path = page ? ancestorsOf(pages, page.id) : []

  const crumb =
    view === 'home' ? (
      <span />
    ) : page ? (
      <>
        <Wheel chapters={chapters.length} current={(index) => index === chapterAt} size={20} />
        {path.length > 0 ? (
          <>
            {path.map((ancestor, index) => (
              <Fragment key={ancestor.id}>
                <button
                  type="button"
                  onClick={() => onOpenPage(ancestor.id)}
                  className="min-w-0 truncate rounded outline-none hover:text-primary hover:underline focus-visible:ring-1 focus-visible:ring-line-focus"
                >
                  {index === 0 ? `${chapterAt + 1}. ` : ''}
                  {ancestor.title}
                </button>
                <i className="shrink-0 not-italic text-tertiary">/</i>
              </Fragment>
            ))}
            <span className="truncate text-tertiary">{page.title}</span>
          </>
        ) : (
          <span className="truncate text-tertiary">
            {t('Chapter {number} of {total}', { number: chapterAt + 1, total: chapters.length })}
          </span>
        )}
      </>
    ) : null

  return (
    <>
      <WikiBar
        crumb={crumb}
        currentPageId={page?.id}
        onAsk={onAsk}
        onMap={() => onOpenMap(page?.id)}
        onOpenChanges={onOpenChanges}
        onCopyPage={view === 'page' && page ? onCopyPage : undefined}
        onOpenSettings={onOpenSettings}
      />
      <div
        ref={scroller}
        className="wiki-read scrollbar-thin min-h-0 flex-1 scroll-smooth overflow-y-auto [scroll-padding-top:16px] motion-reduce:scroll-auto"
      >
        {view === 'home' ? (
          <div className="grid grid-cols-[minmax(0,660px)] justify-center gap-12 px-8 pt-5">
            <WikiHome
              projectName={project.name}
              summary={summary}
              pages={pages}
              changes={wiki.changes}
              tasks={tasks}
              onOpenPage={onOpenPage}
              onOpenTask={onOpenTask}
            />
          </div>
        ) : page ? (
          <WikiArticle
            teamId={teamId}
            project={project}
            page={page}
            pages={pages}
            blocks={blocks}
            notes={notes}
            tasks={tasks}
            whenText={whenOf(page, wiki, versions?.items)}
            activePart={activePart}
            editFor={editFor}
            suggestion={suggestion}
            onOpenPage={onOpenPage}
            onOpenChanges={onOpenChanges}
            onOpenMap={(id) => onOpenMap(id)}
            onOpenNuphosLink={onOpenNuphosLink}
            onOpenConversation={onOpenConversation}
            onOpenNote={onOpenNote}
            onStartEdit={onStartEdit}
            onCopyPart={onCopyPart}
          />
        ) : null}
      </div>
    </>
  )
}
