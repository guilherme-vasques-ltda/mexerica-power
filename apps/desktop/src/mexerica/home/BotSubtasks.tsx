import { useState } from 'react'

import { SidebarSectionHeading } from '../../components/sidebar/SidebarSectionHeading'
import { SidebarNavItem } from '../../components/SidebarNavItem'
import { t } from '../../i18n'

import type { Item } from '../../components/sidebar/types'

export function BotSubtasks({
  items,
  onSelect,
}: {
  items: Item[]
  onSelect: (key: string) => void
}) {
  const [expanded, setExpanded] = useState(false)

  if (!items.length) return null

  return (
    <div className="mb-1 flex flex-col">
      <SidebarSectionHeading
        section={{ title: t('Bot sub-tasks'), items }}
        collapsed={!expanded}
        toggle={() => setExpanded((value) => !value)}
      />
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
            trailing={
              item.dot === 'waiting' ? (
                <span className="text-xs text-warning">{t('Waiting for you')}</span>
              ) : (
                item.trailing
              )
            }
            onClick={() => onSelect(item.key)}
          />
        ))}
    </div>
  )
}
