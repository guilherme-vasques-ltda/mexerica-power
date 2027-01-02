// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { inCard } from './bar-view.ts'
import { sky } from './copy.ts'
import { JobResults } from './JobResults'

import type { BarView } from './bar-view.ts'

/** What does not fit in the pill and has to be read whole. */
export function BarLines({ view }: { view: BarView }) {
  const { results, left, warning, back, said } = view
  const detail = inCard(view) ? view.detail : null

  if (!detail && !results.length && !left && !warning && !back && !said) return null

  return (
    <div className="space-y-1 px-3 py-2.5 text-[13px] leading-[18px]">
      {detail && (
        <p data-bar-detail className="break-words text-main">
          {detail}
        </p>
      )}
      {results.length > 0 && <JobResults results={results} />}
      {left && (
        <p data-bar-left className="break-words text-main">
          {left}
        </p>
      )}
      {warning && (
        <p data-bar-warning className="break-words text-main">
          {warning}
        </p>
      )}
      {back && (
        <p data-bar-back className="break-words text-secondary">
          {back}
        </p>
      )}
      {said && (
        <p data-bar-said={said.who} className="line-clamp-2 break-words text-secondary">
          <span className="font-semibold text-main">
            {sky(said.who === 'user' ? 'You|caption' : 'Skyberga|caption')}:{' '}
          </span>
          {said.text}
        </p>
      )}
    </div>
  )
}
