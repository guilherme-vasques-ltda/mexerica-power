import { ArrowLeft, ChevronRight } from 'lucide-react'
import { Fragment } from 'react'

import { t } from '../../i18n'

/** Where a page of Connect your AI (or another page with a trail) sits, with a way back to the list and to each step before. */
export function ConnectAiCrumbs({
  trail,
  onHome,
  home = t('Connect your AI'),
}: {
  trail: { label: string; go?: () => void }[]
  onHome: () => void
  /** The page the arrow goes back to; Connect your AI unless another page reuses the trail. */
  home?: string
}) {
  return (
    <nav
      aria-label={home}
      className="mb-4 flex flex-wrap items-center gap-1 text-[13px] text-tertiary"
    >
      <button
        type="button"
        onClick={onHome}
        className="flex items-center gap-1 rounded px-1 py-0.5 text-secondary hover:bg-state-hover hover:text-main"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        {home}
      </button>
      {trail.map(({ label, go }, index) => (
        <Fragment key={label}>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          {go ? (
            <button
              type="button"
              onClick={go}
              className="rounded px-1 py-0.5 text-secondary hover:bg-state-hover hover:text-main"
            >
              {label}
            </button>
          ) : (
            <span
              aria-current={index === trail.length - 1 ? 'page' : undefined}
              className="px-1 font-medium text-main"
            >
              {label}
            </span>
          )}
        </Fragment>
      ))}
    </nav>
  )
}
