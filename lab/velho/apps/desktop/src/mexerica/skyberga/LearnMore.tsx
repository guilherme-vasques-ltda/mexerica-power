import { sky } from './copy.ts'

import type { ReactNode } from 'react'

/** Details the person rarely needs, closed until asked: "Learn more". */
export function LearnMore({ children }: { children: ReactNode }) {
  return (
    <details data-learn-more className="group text-[12px] text-tertiary">
      <summary className="w-fit cursor-pointer list-none rounded text-secondary underline underline-offset-2 outline-none hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus [&::-webkit-details-marker]:hidden">
        <span className="group-open:hidden">{sky('Learn more')}</span>
        <span className="hidden group-open:inline">{sky('Show less')}</span>
      </summary>
      <div className="mt-2 space-y-1.5">{children}</div>
    </details>
  )
}
