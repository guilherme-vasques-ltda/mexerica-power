import { useState } from 'react'

import { SidebarSectionHeading } from '../../components/sidebar/SidebarSectionHeading'
import { SidebarNavItem } from '../../components/SidebarNavItem'
import { t } from '../../i18n'

import { SidebarStatusBadges } from './SidebarStatusBadges'
import { countSidebarStatuses } from './sidebarStatusCounts'
import { useSidebarStatusCounters } from './sidebarStatusPreference'

import type { Item } from '../../components/sidebar/types'

export function BotSubtasks({
  items,
  onSelect,
}: {
  items: Item[]
  onSelect: (key: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const countersShown = useSidebarStatusCounters()

  if (!items.length) return null

  return (
    <div className="mb-1 flex flex-col">
      <div className="flex items-center">
        <SidebarSectionHeading
          section={{ title: t('Bot sub-tasks'), items }}
          collapsed={!expanded}
          toggle={() => setExpanded((value) => !value)}
        />
        {!expanded && <SidebarStatusBadges counts={countSidebarStatuses(items)} className="mr-2" />}
      </div>
      {expanded &&
        items.map((item) => (
          <SidebarNavItem
            key={item.key}
            icon={null}
            label={item.label}
            active={Boolean(item.active)}
            disabled={!item.enabled}
            twoLine
            preview={item.botOrigin}
            dot={item.dot}
            trailing={
              <>
                {countersShown && item.failed && item.trailing ? undefined : item.trailing}
                <SidebarStatusBadges counts={countSidebarStatuses([item])} variant="row" />
              </>
            }
            onClick={() => onSelect(item.key)}
          />
        ))}
    </div>
  )
}
