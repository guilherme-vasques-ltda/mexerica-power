// The first writing: chapters filling the wheel, the pages already open to read.
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { chapterIndex, chapterOf, childrenOf, readingOrder } from './book'
import { Wheel } from './WikiGlyphs'

import type { WikiAnswer, WikiPage } from '../../../../shared/mexerica/project-wiki.ts'

export function WikiWriting({
  wiki,
  pages,
  waitingComputer,
  stopping,
  onStop,
  onOpenPage,
}: {
  wiki: WikiAnswer
  pages: WikiPage[]
  waitingComputer?: string
  stopping?: boolean
  onStop: () => void
  onOpenPage: (pageId: string) => void
}) {
  const flat = readingOrder(pages)
  const chapters = childrenOf(pages, null)
  const done = Math.max(0, wiki.progress?.done ?? 0)
  const total = Math.max(wiki.progress?.total ?? pages.length, done)
  const ready = flat.slice(0, Math.min(done, flat.length))
  const now = flat[done]?.page
  const slices = chapters.length || total || 8
  const chapterDone = (index: number) => {
    if (chapters.length === 0) return index < done

    const chapter = chapters[index]
    const entries = flat
      .map((entry, at) => ({ entry, at }))
      .filter(({ entry }) => chapterOf(pages, entry.page.id)?.id === chapter.id)

    return entries.length > 0 && entries.every(({ at }) => at < done)
  }
  const status =
    wiki.pending && wiki.waiting === 'computer'
      ? waitingComputer
        ? t('Waiting for the computer {name}.', { name: waitingComputer })
        : t('Waiting for the computer.')
      : now
        ? t('Now: {title}', { title: now.title })
        : total
          ? t('Finishing')
          : ''

  return (
    <div className="grid grid-cols-[minmax(0,660px)] justify-center gap-12 px-8 pt-5">
      <div className="min-w-0 pb-10">
        <div
          role="status"
          className="mb-6 flex items-center gap-4 rounded-[14px] bg-surface-panel px-4 py-3.5"
        >
          <Wheel chapters={slices} current={chapterDone} size={56} />
          <div className="min-w-0 flex-1">
            <strong className="block text-[15px] font-semibold tabular-nums text-primary">
              {total
                ? t('{done} of {total} pages written', { done, total })
                : t('Planning the chapters')}
            </strong>
            {status && <small className="text-[12.5px] text-secondary">{status}</small>}
          </div>
          {wiki.canEdit && (
            <Button size="sm" variant="secondary" disabled={stopping} onClick={onStop}>
              {t('Stop')}
            </Button>
          )}
        </div>
        <p className="text-[12.5px] text-secondary">
          {t('You can leave. What is already written stays saved.')}
        </p>
        {ready.length > 0 && (
          <>
            <h2 className="mt-9 mb-1 text-[18px] leading-[1.3] font-semibold text-primary">
              {t('Ready to read')}
            </h2>
            <ul>
              {ready
                .slice(-8)
                .reverse()
                .map(({ page }) => (
                  <li key={page.id}>
                    <button
                      type="button"
                      onClick={() => onOpenPage(page.id)}
                      className="flex w-[calc(100%+16px)] -mx-2 items-baseline gap-2 rounded-lg px-2 py-1.5 text-start text-[13px] outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
                    >
                      <span className="min-w-0 flex-1 text-primary">{page.title}</span>
                      <small className="shrink-0 text-[12.5px] whitespace-nowrap text-secondary">
                        {t('Chapter {number}', {
                          number: Math.max(1, chapterIndex(pages, page.id) + 1),
                        })}
                      </small>
                    </button>
                  </li>
                ))}
            </ul>
          </>
        )}
      </div>
    </div>
  )
}
