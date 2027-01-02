import { ChevronRight } from 'lucide-react'

import type { ReactNode } from 'react'

/** The folded part of a discreet notice: a small text button that opens what is under it. */
export function QuietDetails({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group ms-5">
      <summary className="inline-flex w-fit cursor-pointer list-none items-center gap-1 rounded text-[12px] font-medium text-tertiary outline-none hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus [&::-webkit-details-marker]:hidden">
        {label}
        <ChevronRight
          aria-hidden
          className="size-3.5 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none"
        />
      </summary>
      {children}
    </details>
  )
}
