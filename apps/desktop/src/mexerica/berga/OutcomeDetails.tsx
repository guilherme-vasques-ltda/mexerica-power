import { ChevronRight } from 'lucide-react'
import { useState } from 'react'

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
  const [open, setOpen] = useState(false)

  return (
    <div className="mt-1">
      <p className="whitespace-pre-wrap break-words text-primary">{outcome.summary}</p>
      {(outcome.evidence || outcome.remaining) && (
        <details className="mt-1" onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary
            aria-label={t('Outcome details')}
            className="inline-flex w-fit cursor-pointer list-none items-center gap-1 rounded text-[12px] font-medium text-secondary outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-line-focus [&::-webkit-details-marker]:hidden"
          >
            <ChevronRight
              aria-hidden
              className={`size-3.5 shrink-0 transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
            />
            {t('View details')}
          </summary>
          <div className="mt-1.5 mb-1 flex flex-col gap-2 pl-5">
            {outcome.evidence && <OutcomeField label={t('Evidence')} text={outcome.evidence} />}
            {outcome.remaining && <OutcomeField label={t('Next steps')} text={outcome.remaining} />}
          </div>
        </details>
      )}
    </div>
  )
}
