import clsx from 'clsx'
import { Check } from 'lucide-react'

/** A question's number in a ring, or a check on ink once it is answered. */
export function QuestionMarker({ number, answered }: { number: number; answered: boolean }) {
  return (
    <span
      aria-hidden
      className={clsx(
        'flex size-5 shrink-0 items-center justify-center rounded-full',
        answered
          ? 'bg-action-primary text-inverse'
          : 'border-[1.5px] border-action-primary/[0.28] text-[11px] font-semibold text-tertiary',
      )}
    >
      {answered ? <Check className="size-3" strokeWidth={3} /> : number}
    </span>
  )
}
