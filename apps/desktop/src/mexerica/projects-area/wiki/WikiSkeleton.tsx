// The screen's loading shape: the index bars on the canvas and a page's lines on the sheet.
import { t } from '../../../i18n'

const bar = 'animate-pulse rounded-lg bg-surface-sunken motion-reduce:animate-none'

export function WikiSkeleton() {
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-surface-canvas text-main">
      <div className="titlebar-drag desk-titlebar-row shrink-0" />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside className="flex w-[272px] shrink-0 flex-col px-3 pt-1" aria-hidden="true">
          <div className="flex h-12 items-center gap-2 pe-2">
            <span className={`${bar} size-8`} />
            <span className={`${bar} size-6 rounded-full`} />
            <div className="min-w-0 flex-1 space-y-1.5">
              <span className={`${bar} block h-3.5 w-28`} />
              <span className={`${bar} block h-3 w-10`} />
            </div>
          </div>
          <span className={`${bar} mx-2 mt-1 mb-2 h-[34px]`} />
          <div className="space-y-2 px-2 pt-1">
            <span className={`${bar} block h-5 w-4/5`} />
            <span className={`${bar} block h-5 w-3/5`} />
            <span className={`${bar} block h-5 w-2/3`} />
            <span className={`${bar} block h-5 w-1/2 ps-4`} />
            <span className={`${bar} block h-5 w-3/5 ps-4`} />
            <span className={`${bar} block h-5 w-2/5 ps-4`} />
            <span className={`${bar} mt-4 block h-5 w-3/4`} />
          </div>
        </aside>
        <main
          role="status"
          aria-label={t('Loading…')}
          className="mt-1 me-2 mb-2 ms-1 min-w-0 flex-1 overflow-hidden rounded-[14px] bg-surface-sheet shadow-[shadow:var(--sheet-shadow)]"
        >
          <div className="flex h-12 items-center px-5">
            <span className={`${bar} h-4 w-48`} />
          </div>
          <div className="grid grid-cols-[minmax(0,660px)] justify-center gap-12 px-8 pt-5">
            <div className="space-y-4 pb-10">
              <span className={`${bar} block h-7 w-2/3`} />
              <span className={`${bar} block h-3.5 w-48`} />
              <div className="space-y-3 pt-4">
                <span className={`${bar} block h-4 w-full`} />
                <span className={`${bar} block h-4 w-11/12`} />
                <span className={`${bar} block h-4 w-4/5`} />
              </div>
              <div className="space-y-3 pt-5">
                <span className={`${bar} block h-5 w-1/2`} />
                <span className={`${bar} block h-4 w-full`} />
                <span className={`${bar} block h-4 w-10/12`} />
              </div>
            </div>
          </div>
        </main>
      </div>
      <span className="sr-only">{t('Loading…')}</span>
    </div>
  )
}
