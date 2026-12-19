import { t } from '../../i18n'

import type { BergaStepOutcome } from './contract'

function OutcomeField({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <h4 className="text-[12px] font-semibold text-secondary">{label}</h4>
      <p className="mt-0.5 whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-primary">
        {text}
      </p>
    </div>
  )
}

export function OutcomeDetails({ outcome }: { outcome: BergaStepOutcome }) {
  return (
    <details className="mt-2 rounded-lg bg-surface-sunken px-3 py-2">
      <summary className="cursor-pointer select-none rounded text-[12px] font-medium text-secondary outline-none focus-visible:ring-2 focus-visible:ring-line-focus">
        {t('Outcome details')}
      </summary>
      <div className="mt-2 flex flex-col gap-3">
        <OutcomeField label={t('Summary')} text={outcome.summary} />
        {outcome.evidence && <OutcomeField label={t('Evidence')} text={outcome.evidence} />}
        {outcome.remaining && <OutcomeField label={t('Next steps')} text={outcome.remaining} />}
      </div>
    </details>
  )
}
