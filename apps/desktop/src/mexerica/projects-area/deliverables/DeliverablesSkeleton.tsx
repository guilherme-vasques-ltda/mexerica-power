import { t } from '../../../i18n'

/** The deliverables list while it loads: two folders of three rows. */
export function DeliverablesSkeleton() {
  return (
    <div role="status" className="animate-pulse space-y-6 motion-reduce:animate-none">
      <span className="sr-only">{t('Loading…')}</span>
      {[0, 1].map((section) => (
        <div key={section} className="space-y-2">
          <div className="h-3.5 w-28 rounded bg-surface-muted" />
          <div className="overflow-hidden rounded-xl border border-line-control">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-center gap-3 px-4 py-3">
                <div className="size-4 rounded bg-surface-muted" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-2/5 rounded bg-surface-muted" />
                  <div className="h-3 w-1/4 rounded bg-surface-muted" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
