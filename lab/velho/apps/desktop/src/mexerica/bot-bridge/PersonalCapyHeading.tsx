import clsx from 'clsx'

import { SIDEBAR_GROUP_TITLE_CLASS } from '../../components/SidebarNavItem'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { useSectionHandle } from '../home/sectionArranging'
import { SectionMoveMenu } from '../home/SectionMoveMenu'
import { SidebarGroupTitle } from '../home/SidebarGroupTitle'

export type CapyFold = { collapsed: boolean; toggle: () => void }

/**
 * The title row of Capy Captains. On Bots it folds like the other sections, and "Manage" shows
 * only under the pointer or keyboard focus, keeping its place so the title never moves.
 */
export function CapyHeading({
  fold,
  count,
  onManage,
}: {
  fold?: CapyFold
  count?: number
  onManage: () => void
}) {
  const handle = useSectionHandle()
  const title = t('Capy Captains')

  return (
    <div className="group/capy flex items-center justify-between gap-1" {...handle}>
      {fold ? (
        <SidebarGroupTitle
          name={title}
          count={count}
          collapsed={fold.collapsed}
          onToggle={fold.toggle}
        />
      ) : (
        <h3 className={clsx(SIDEBAR_GROUP_TITLE_CLASS, 'min-w-0 truncate')} title={title}>
          {title}
        </h3>
      )}
      <Button
        size="xs"
        variant="ghost"
        className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover/capy:opacity-100 group-has-[:focus-visible]/capy:opacity-100"
        onClick={onManage}
      >
        {t('Manage')}
      </Button>
      <SectionMoveMenu name={title} />
    </div>
  )
}
