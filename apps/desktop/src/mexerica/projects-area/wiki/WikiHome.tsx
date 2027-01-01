// The opening page of the book: the project's summary, its chapters and what is moving.
import { useMemo } from 'react'

import { t } from '../../../i18n'
import { stateLabel } from '../model'

import { childrenOf } from './book'
import { formatMoment } from './when'

import type { WikiChangeSummary, WikiPage } from '../../../../shared/mexerica/project-wiki.ts'
import type { AreaTask } from '../model'

export function WikiHome({
  projectName,
  summary,
  pages,
  changes,
  tasks,
  onOpenPage,
  onOpenTask,
}: {
  projectName: string
  summary?: string
  pages: WikiPage[]
  changes: WikiChangeSummary[]
  tasks: AreaTask[]
  onOpenPage: (pageId: string) => void
  onOpenTask: (task: AreaTask) => void
}) {
  const chapters = childrenOf(pages, null)
  const moved = useMemo(
    () =>
      changes
        .filter((change) => pages.some((page) => page.id === change.page))
        .toSorted((a, b) => b.at.localeCompare(a.at))
        .slice(0, 4),
    [changes, pages],
  )
  const underway = tasks.filter((task) => task.state === 'waiting' || task.state === 'working')

  return (
    <article className="min-w-0 pb-10">
      <h1
        tabIndex={-1}
        className="text-[22px] leading-[1.25] font-bold tracking-[-0.01em] text-primary"
      >
        {projectName}
      </h1>
      {summary && (
        <p className="mt-3.5 text-[18px] leading-[1.5] whitespace-pre-line text-primary">
          {summary}
        </p>
      )}
      <h2 className="mt-9 mb-1 text-[18px] leading-[1.3] font-semibold text-primary">
        {t('Chapters')}
      </h2>
      <ul className="-mx-2 columns-2 gap-6">
        {chapters.map((page, index) => (
          <li key={page.id} className="break-inside-avoid">
            <button
              type="button"
              onClick={() => onOpenPage(page.id)}
              className="grid w-full grid-cols-[14px_minmax(0,1fr)] items-start gap-x-2 rounded-[10px] p-2 text-start outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
            >
              <span className="text-[13px] leading-[22px] tabular-nums text-tertiary">
                {index + 1}
              </span>
              <span className="min-w-0">
                <strong className="block text-[15px] font-semibold text-primary">
                  {page.title}
                </strong>
                <small className="block text-[13px] text-secondary">{page.about}</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {moved.length > 0 && (
        <>
          <h2 className="mt-9 mb-1 text-[18px] leading-[1.3] font-semibold text-primary">
            {t('Changed lately')}
          </h2>
          <ul>
            {moved.map((change) => {
              const page = pages.find((item) => item.id === change.page)

              return (
                <li key={`${change.page}:${change.at}:${change.reason ?? change.heading ?? ''}`}>
                  <button
                    type="button"
                    onClick={() => page && onOpenPage(page.id)}
                    className="flex w-[calc(100%+16px)] -mx-2 items-baseline gap-2 rounded-lg px-2 py-1.5 text-start text-[13px] outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
                  >
                    <span className="min-w-0 flex-1 text-primary">
                      {change.reason ?? change.heading ?? page?.title}
                    </span>
                    <small className="shrink-0 text-[12.5px] whitespace-nowrap text-secondary">
                      {formatMoment(change.at)}
                    </small>
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}
      {underway.length > 0 && (
        <>
          <h2 className="mt-9 mb-1 text-[18px] leading-[1.3] font-semibold text-primary">
            {t('In progress')}
          </h2>
          <ul>
            {underway.map((task) => (
              <li key={task.ref}>
                <button
                  type="button"
                  onClick={() => onOpenTask(task)}
                  className="flex w-[calc(100%+16px)] -mx-2 items-baseline gap-2 rounded-lg px-2 py-1.5 text-start text-[13px] outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
                >
                  <span className="min-w-0 flex-1 text-primary">{task.title}</span>
                  <small
                    className={`shrink-0 text-[12.5px] whitespace-nowrap ${
                      task.state === 'waiting'
                        ? 'font-semibold text-status-attention'
                        : 'text-secondary'
                    }`}
                  >
                    {stateLabel(task.state)}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </article>
  )
}
