import { PageCrumbs } from '../../shell/PageCrumbs'

import type { ReactNode } from 'react'

/** The page frame the project page uses: crumbs above a readable column. */
export function DeliverablesFrame({
  home,
  onHome,
  trail,
  children,
}: {
  home: string
  onHome: () => void
  trail: { label: string; go?: () => void }[]
  children: ReactNode
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
      <div className="mx-auto w-full max-w-[760px] px-6 pt-6 pb-10">
        <PageCrumbs home={home} onHome={onHome} trail={trail} />
        {children}
      </div>
    </div>
  )
}
