// The frame every page under a project uses (the project page, its deliverables): the crumbs
// back to where the person came from above one readable column.
import { t } from '../../i18n'
import { PageCrumbs } from '../shell/PageCrumbs'

import type { ReactNode } from 'react'

export function ProjectPageFrame({
  area,
  trail,
  onClose,
  wide = false,
  children,
}: {
  area: boolean
  trail: { label: string; go?: () => void }[]
  onClose: () => void
  /** Room for a side panel beside the column, as the comments of a deliverable. */
  wide?: boolean
  children: ReactNode
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
      <div
        className={`mx-auto w-full ${wide ? 'max-w-[1000px]' : 'max-w-[640px]'} px-6 pt-6 pb-10`}
      >
        <PageCrumbs home={area ? t('Projects') : t('Tasks')} onHome={onClose} trail={trail} />
        {children}
      </div>
    </div>
  )
}
