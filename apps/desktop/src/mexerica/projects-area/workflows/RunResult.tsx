import { t } from '../../../i18n'

import { CorrectionReview } from './CorrectionReview'
import type { CorrectionContext } from './CorrectionReview'

import type { WorkflowRun } from './model'

export function RunResult({
  run,
  open,
  correction,
}: {
  run: WorkflowRun
  open: boolean
  correction?: CorrectionContext
}) {
  const verdict = run.lastVerdict?.items ?? []

  return (
    <>
      {correction && <CorrectionReview run={run} context={correction} />}
      {run.lastOutput && (
        <details className="text-[12.5px]" open={open || undefined}>
          <summary className="w-fit cursor-pointer select-none rounded text-[12px] font-medium text-secondary outline-none hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus">
            {t('Last output')}
          </summary>
          <div className="mt-1.5 whitespace-pre-wrap break-words leading-relaxed text-secondary">
            {run.lastOutput}
          </div>
        </details>
      )}
      {verdict.length > 0 && (
        <div className="space-y-1">
          <p className="text-[12px] font-medium text-secondary">{t('Check results')}</p>
          <ul className="space-y-1 text-[12px] text-secondary">
            {verdict.map((item, index) => (
              <li key={`${item.item}:${item.state}:${String(index)}`} className="break-words">
                <span className="font-medium text-main">{item.item}</span> <span>{item.state}</span>
                {item.reason && <span> · {item.reason}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}
