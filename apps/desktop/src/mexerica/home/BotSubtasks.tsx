import { useState } from 'react'

import { SidebarSectionHeading } from '../../components/sidebar/SidebarSectionHeading'
import { SidebarNavItem } from '../../components/SidebarNavItem'
import { t } from '../../i18n'

import { ConsultationRows } from './ConsultationRows'

import type { ConsultationRowsProps } from './ConsultationRows'
import type { Item } from '../../components/sidebar/types'

export function BotSubtasks({
  items,
  onSelect,
  consultations,
}: {
  items: Item[]
  onSelect: (key: string) => void
  consultations?: ConsultationRowsProps | null
}) {
  const [expanded, setExpanded] = useState(false)

  if (!items.length && !consultations) return null

  return (
    <div className="mb-1 flex flex-col">
      <SidebarSectionHeading
        section={{ title: t('Bot sub-tasks'), items }}
        collapsed={!expanded}
        toggle={() => setExpanded((value) => !value)}
      />
      {expanded && consultations && (
        <ConsultationRows key={JSON.stringify(consultations.scope)} {...consultations} />
      )}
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
