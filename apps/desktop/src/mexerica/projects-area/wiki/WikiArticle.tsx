// One page of the book: title, parts, what is inside, where it came from and the side rail.
import { ArrowLeft, ArrowRight, History, Waypoints } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { memberDisplayName, useTeamMembers } from '../../../lib/bindingAccess'

import {
  ancestorsOf,
  blocksOfPage,
  childrenOf,
  readingOrder,
  relationsOf,
  RELATION_KINDS,
} from './book'
import { WikiBlockView } from './WikiBlockView'
import { RelationLine } from './WikiGlyphs'
import { WikiSources } from './WikiSources'

import type { WikiBlock, WikiPage } from '../../../../shared/mexerica/project-wiki.ts'
import type { ProjectNote, ServerProject } from '../../projects/contract'
import type { AreaTask } from '../model'
import type { RelationKind } from './book'
import type { BlockEdit } from './WikiBlockView'

export type SuggestionActions = {
  open: Record<string, boolean>
  savingId?: string
  onToggle: (block: WikiBlock) => void
  onAccept: (block: WikiBlock) => void
  onDismiss: (block: WikiBlock) => void
}

export function WikiArticle({
  teamId,
  project,
  page,
  pages,
  blocks,
  notes,
  tasks,
  whenText,
  activePart,
  editFor,
  suggestion,
  onOpenPage,
  onOpenChanges,
  onOpenMap,
  onOpenNuphosLink,
  onOpenConversation,
  onOpenNote,
  onStartEdit,
  onCopyPart,
}: {
  teamId: string
  project: ServerProject
  page: WikiPage
  pages: WikiPage[]
  blocks: WikiBlock[]
  notes: ProjectNote[]
  tasks: AreaTask[]
  whenText: string
  activePart?: string
  editFor?: (block: WikiBlock) => BlockEdit | undefined
  suggestion?: SuggestionActions
  onOpenPage: (pageId: string) => void
  onOpenChanges: (pageId?: string) => void
  onOpenMap: (pageId: string) => void
  onOpenNuphosLink?: (href: string, beside?: boolean) => boolean
  onOpenConversation?: (sessionId: string) => void
  onOpenNote: (note?: ProjectNote) => void
  onStartEdit?: (block: WikiBlock) => void
  onCopyPart?: (block: WikiBlock) => void
}) {
  const members = useTeamMembers(teamId)
  const user = useCurrentUser()
  const [more, setMore] = useState<Record<string, boolean>>({})
  const parts = blocksOfPage(blocks, page.id)
  const toc = parts.filter((block) => block.heading)
  const relations = relationsOf(pages, page)
  const hasRelations = RELATION_KINDS.some((kind) => relations[kind].length > 0)
  const inside = childrenOf(pages, page.id)
  const ancestors = ancestorsOf(pages, page.id)
  const order = readingOrder(pages).map((entry) => entry.page)
  const at = order.findIndex((item) => item.id === page.id)
  const previous = at > 0 ? order[at - 1] : undefined
  const next = at >= 0 && at < order.length - 1 ? order[at + 1] : undefined
  const showRail = toc.length > 1 || hasRelations
  const byName = (id: string) => {
    if (id === user?.id) return t('you')
    const member = members.find((item) => item.id === id)

    return member ? memberDisplayName(member) : ''
  }
  const relationLabel: Record<RelationKind, string> = {
    need: t('Read before'),
    used: t('Who uses it'),
    also: t('See also'),
  }

  return (
    <div
      className={`grid grid-cols-[minmax(0,660px)] justify-center gap-12 px-8 pt-5 ${
        showRail ? 'min-[1180px]:grid-cols-[minmax(0,660px)_212px]' : ''
      }`}
    >
      <article className="min-w-0 pb-10">
        <h1
          tabIndex={-1}
          className="text-[22px] leading-[1.25] font-bold tracking-[-0.01em] text-primary"
        >
          {page.title}
        </h1>
        <p className="-ms-1.5 mt-1.5 flex min-h-6 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-tertiary">
          <button
            type="button"
            onClick={() => onOpenChanges(page.id)}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-[3px] outline-none hover:bg-state-hover hover:text-primary focus-visible:ring-1 focus-visible:ring-line-focus"
          >
            <History aria-hidden className="size-[13px]" />
            {whenText}
          </button>
        </p>
        {parts.map((block) => (
          <WikiBlockView
            key={block.id}
            block={block}
            page={page}
            pages={pages}
            teamId={teamId}
            projectId={project.id}
            byName={block.by === 'ai' ? undefined : byName(block.by)}
            edit={editFor?.(block)}
            suggestionOpen={Boolean(suggestion?.open[block.id])}
            suggestionSaving={suggestion?.savingId === block.id}
            onOpenPage={onOpenPage}
            onOpenNuphosLink={onOpenNuphosLink}
            onStartEdit={onStartEdit}
            onCopyPart={onCopyPart}
            onToggleSuggestion={suggestion?.onToggle}
            onAcceptSuggestion={suggestion?.onAccept}
            onDismissSuggestion={suggestion?.onDismiss}
          />
        ))}
        {inside.length > 0 && (
          <section className="mt-9">
            <h2 className="text-[15px] leading-[1.3] font-semibold text-primary">
              {ancestors.length > 0 ? t('Inside this page') : t('In this chapter')}
            </h2>
            <ul className="mt-1">
              {inside.map((child) => (
                <li key={child.id}>
                  <button
                    type="button"
                    onClick={() => onOpenPage(child.id)}
                    className="block w-[calc(100%+16px)] -mx-2 rounded-lg p-2 text-start outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
                  >
                    <strong className="block text-[13px] font-semibold text-link">
                      {child.title}
                    </strong>
                    <small className="block text-[12.5px] text-secondary">{child.about}</small>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <WikiSources
          teamId={teamId}
          project={project}
          page={page}
          blocks={parts}
          notes={notes}
          tasks={tasks}
          onOpenNote={onOpenNote}
          onOpenConversation={onOpenConversation}
        />
        <nav aria-label={t('Previous and next page')} className="mt-9 grid grid-cols-2 gap-3">
          {previous && (
            <button
              type="button"
              onClick={() => onOpenPage(previous.id)}
              className="min-w-0 rounded-xl border border-line-control px-3.5 py-3 text-start outline-none transition-colors hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
            >
              <small className="flex items-center gap-1 text-[12px] text-secondary">
                <ArrowLeft aria-hidden className="size-3.5 rtl:rotate-180" />
                {t('Previous')}
              </small>
              <strong className="block text-[13px] font-semibold break-words text-primary">
                {previous.title}
              </strong>
            </button>
          )}
          {next && (
            <button
              type="button"
              onClick={() => onOpenPage(next.id)}
              className="col-start-2 min-w-0 rounded-xl border border-line-control px-3.5 py-3 text-end outline-none transition-colors hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
            >
              <small className="flex items-center justify-end gap-1 text-[12px] text-secondary">
                {t('Next|wiki')}
                <ArrowRight aria-hidden className="size-3.5 rtl:rotate-180" />
              </small>
              <strong className="block text-[13px] font-semibold break-words text-primary">
                {next.title}
              </strong>
            </button>
          )}
        </nav>
      </article>
      {showRail && (
        <aside
          aria-label={t('About this page')}
          className="order-2 mb-8 grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-6 border-t border-line-control pt-5 text-[12.5px] min-[1180px]:sticky min-[1180px]:top-0 min-[1180px]:order-none min-[1180px]:mb-0 min-[1180px]:block min-[1180px]:max-h-[calc(100dvh-130px)] min-[1180px]:self-start min-[1180px]:overflow-y-auto min-[1180px]:border-t-0 min-[1180px]:pt-2 min-[1180px]:pb-6 min-[1180px]:[scrollbar-width:none] min-[1180px]:[&_section+section]:mt-5"
        >
          {toc.length > 1 && (
            <section className="hidden min-[1180px]:block">
              <h2 className="mb-1 text-[12px] font-semibold text-primary">{t('On this page')}</h2>
              <ul>
                {toc.map((block) => (
                  <li key={block.id}>
                    <button
                      type="button"
                      data-wiki-toc={block.id}
                      aria-current={activePart === block.id ? 'true' : undefined}
                      onClick={() =>
                        document
                          .getElementById(`wiki-part-${block.id}`)
                          ?.scrollIntoView?.({ block: 'start' })
                      }
                      className={`block w-full rounded px-0 py-[3px] text-start text-[12.5px] leading-[1.4] outline-none hover:text-link focus-visible:ring-1 focus-visible:ring-line-focus ${
                        activePart === block.id ? 'font-semibold text-primary' : 'text-secondary'
                      }`}
                    >
                      {block.heading}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {hasRelations && (
            <section>
              <h2 className="mb-1 text-[12px] font-semibold text-primary">{t('Relations')}</h2>
              {RELATION_KINDS.filter((kind) => relations[kind].length > 0).map((kind) => {
                const list = relations[kind]
                const expanded = more[kind]

                return (
                  <div key={kind} className="mt-2.5 first-of-type:mt-1.5">
                    <span className="flex items-center gap-1.5 text-[12px] text-tertiary">
                      <RelationLine kind={kind} />
                      {relationLabel[kind]}
                    </span>
                    <ul>
                      {list.slice(0, expanded ? 99 : 5).map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => onOpenPage(item.id)}
                            className="block w-full rounded py-[3px] text-start text-[12.5px] leading-[1.4] text-secondary outline-none hover:text-link focus-visible:ring-1 focus-visible:ring-line-focus"
                          >
                            {item.title}
                          </button>
                        </li>
                      ))}
                      {list.length > 5 && !expanded && (
                        <li>
                          <button
                            type="button"
                            onClick={() => setMore((current) => ({ ...current, [kind]: true }))}
                            className="block w-full rounded py-[3px] text-start text-[12.5px] leading-[1.4] text-secondary outline-none hover:text-link focus-visible:ring-1 focus-visible:ring-line-focus"
                          >
                            {t('More {count}', { count: list.length - 5 })}
                          </button>
                        </li>
                      )}
                    </ul>
                  </div>
                )
              })}
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onOpenMap(page.id)}
                className="mt-3 w-auto min-[1180px]:w-full"
              >
                <Waypoints aria-hidden className="size-4" />
                {t('See on map')}
              </Button>
            </section>
          )}
        </aside>
      )}
    </div>
  )
}
