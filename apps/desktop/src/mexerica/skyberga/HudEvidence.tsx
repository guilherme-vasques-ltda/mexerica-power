import clsx from 'clsx'
import { CircleCheck, CircleHelp, LoaderCircle } from 'lucide-react'

import type { HudEvidence as Evidence } from './evidence-view.ts'

const TONE: Record<Evidence['kind'], string> = {
  checked: 'text-status-success',
  unchanged: 'text-status-warning',
  unconfirmed: 'text-status-warning',
  doing: 'text-secondary',
}
const ICON = {
  checked: CircleCheck,
  unchanged: CircleHelp,
  unconfirmed: CircleHelp,
  doing: LoaderCircle,
} satisfies Record<Evidence['kind'], unknown>

/**
 * What came of the last action, in main's closed codes turned into sentences. A checked
 * result is said quietly; one that was not confirmed is said aloud, with what to do about it.
 * No text read from the app is ever drawn here.
 */
export function HudEvidence({ evidence }: { evidence: Evidence }) {
  const { kind } = evidence
  const sure = kind === 'checked' || kind === 'doing'
  const Icon = ICON[kind]

  return (
    <div
      role={sure ? 'status' : 'alert'}
      data-evidence={kind}
      className={clsx(
        'mx-3 mt-2.5 flex gap-1.5 text-[12px] leading-[17px]',
        !sure && 'rounded-xl border border-status-warning/40 bg-status-warning/10 p-2.5',
      )}
    >
      <Icon
        aria-hidden
        size={14}
        className={clsx(
          'mt-0.5 shrink-0',
          TONE[kind],
          kind === 'doing' && 'animate-spin motion-reduce:animate-none',
        )}
      />
      <div className="min-w-0 text-secondary">
        <p className={clsx(kind !== 'doing' && 'font-semibold', sure ? TONE[kind] : 'text-main')}>
          {evidence.title}
        </p>
        {evidence.advice && <p>{evidence.advice}</p>}
        {evidence.how && <p data-evidence-how>{evidence.how}</p>}
      </div>
    </div>
  )
}
