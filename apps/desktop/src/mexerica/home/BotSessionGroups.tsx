import { ChevronDown, ChevronRight, FolderPlus, MoreHorizontal } from 'lucide-react'
import { useState } from 'react'

import { SidebarSectionList } from '../../components/sidebar/sections-list'
import { IconButton } from '../../components/ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'

import { MAX_SECTIONS, groupBots, rootSessionIds, rowSessionId } from './sections'
import { SessionDialogHost } from './SessionDialogHost'
import { openSessionDialog } from './sessionDialogs'
import { SessionDropTarget } from './SessionDropTarget'
import { SidebarStatusBadges } from './SidebarStatusBadges'
import {
  countSidebarStatuses,
  groupStatusCountsByRow,
  hasStatusCounts,
} from './sidebarStatusCounts'
import { useSidebarStatusCounters } from './sidebarStatusPreference'

import type { Item, Section } from '../../components/sidebar/types'
import type { BotSection, BotSectionsEdit } from './sections'
import type { ComponentProps } from 'react'

type ListProps = Omit<ComponentProps<typeof SidebarSectionList>, 'sections'>

export function NewSessionButton({ teamId, count }: { teamId: string; count: number }) {
  if (count >= MAX_SECTIONS) return null

  return (
    <IconButton
      label={t('New Session')}
      icon={<FolderPlus strokeWidth={1.8} />}
      size="sm"
      className="titlebar-no-drag mr-1"
      onClick={() => openSessionDialog({ kind: 'create', teamId })}
    />
  )
}

function GroupTitle({
  name,
  count,
  collapsed,
  onToggle,
}: {
  name: string
  count: number
  collapsed: boolean
  onToggle: () => void
}) {
  const Chevron = collapsed ? ChevronRight : ChevronDown

  return (
    <button
      type="button"
      aria-expanded={!collapsed}
      aria-label={t('{name}, {count} Bots', { name, count })}
      onClick={onToggle}
      className="flex h-6 min-w-0 flex-1 items-center gap-1 rounded-md px-2 text-left text-[11.5px] font-normal text-tertiary hover:text-secondary focus-visible:ring-1 focus-visible:ring-line-focus"
    >
      <Chevron className="size-3 shrink-0" aria-hidden />
      <span className="min-w-0 truncate">{name}</span>
      <span className="shrink-0 tabular-nums text-tertiary/80">{count}</span>
    </button>
  )
}

function SessionMenu({
  teamId,
  section,
  onToggle,
}: {
  teamId: string
  section: BotSection
  onToggle: () => void
}) {
  return (
    <Menu>
      <MenuTrigger
        render={
          <IconButton
            label={t('Session options')}
            size="sm"
            icon={<MoreHorizontal strokeWidth={1.8} />}
          />
        }
      />
      <MenuContent align="end">
        <MenuItem onClick={() => openSessionDialog({ kind: 'rename', teamId, section })}>
          {t('Rename')}
        </MenuItem>
        <MenuItem onClick={onToggle}>{section.collapsed ? t('Open') : t('Close')}</MenuItem>
        <MenuSeparator />
        <MenuItem
          destructive
          onClick={() => openSessionDialog({ kind: 'delete', teamId, section })}
        >
          {t('Delete Session')}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

/**
 * The Bots list grouped into the person's Sessions (MEP-413), as the phone shows it: each Session
 * with its Bots, then "My Bots". A Bot's row is dragged onto a Session or onto "My Bots";
 * "Move to" in its menu does the same. The Bots on screen are the only ones a Session can place:
 * what a Session lists beyond them is ignored, never fetched.
 */
export function BotSessionGroups({
  teamId,
  sections,
  listProps,
  sessions,
  pinned,
}: {
  teamId: string
  /** What the Bots page shows: the Bots under no title, next to any titled section. */
  sections: Section[]
  listProps: ListProps
  sessions: {
    sections: BotSection[]
    edit: (change: BotSectionsEdit) => Promise<void>
  }
  /** Pinned Bots leave the list; one dropped on a Session is unpinned and placed there. */
  pinned?: { items: Item[]; unpin: (item: Item) => void }
}) {
  const [looseCollapsed, setLooseCollapsed] = useState(false)
  const countersShown = useSidebarStatusCounters()
  const bots: Item[] = sections.flatMap((section) =>
    section.title === undefined ? section.items : [],
  )
  const others = sections.filter((section) => section.title !== undefined)
  const { groups, loose } = groupBots(bots, sessions.sections)
  const roots = rootSessionIds(bots)
  const listed = new Set(bots.flatMap((item) => rowSessionId(item) ?? []))
  const hasSessions = sessions.sections.length > 0
  const drop = (sessionId: string, sectionId: string | null) => {
    const fixed = pinned?.items.find((item) => rowSessionId(item) === sessionId)

    // Only a Bot this list already has, or a pinned one, can be placed; any other id is ignored.
    if (!roots.has(sessionId) && !fixed) return
    if (fixed) pinned?.unpin(fixed)
    void sessions.edit({ kind: 'move', sessionId, sectionId })
  }
  const list = (items: Item[]) => <SidebarSectionList {...listProps} sections={[{ items }]} />
  const withStatusBadges = (items: Item[]) => {
    const perRow = groupStatusCountsByRow(items)

    return items.map((item) => {
      const counts = perRow.get(item.key) ?? countSidebarStatuses([item])

      if (!countersShown || !hasStatusCounts(counts) || (counts.waiting <= 1 && !counts.failed))
        return item
      // The row's own gray alert gives way to the one danger mark the counters draw.
      const trailing = item.failed && item.trailing ? undefined : item.trailing

      return {
        ...item,
        trailing: (
          <>
            {trailing}
            <SidebarStatusBadges counts={counts} variant="row" />
          </>
        ),
      }
    })
  }

  return (
    <>
      {others.length > 0 && <SidebarSectionList {...listProps} sections={others} />}
      {!hasSessions && list(withStatusBadges(bots))}
      {hasSessions &&
        groups.map(({ section, items, count }) => {
          const toggle = () =>
            void sessions.edit({
              kind: 'setCollapsed',
              id: section.id,
              collapsed: !section.collapsed,
            })

          return (
            <SessionDropTarget
              key={section.id}
              teamId={teamId}
              onDropSession={(sessionId) => drop(sessionId, section.id)}
            >
              <div className="flex items-center">
                <GroupTitle
                  name={section.name}
                  count={count}
                  collapsed={section.collapsed}
                  onToggle={toggle}
                />
                <SessionMenu teamId={teamId} section={section} onToggle={toggle} />
                {section.collapsed && (
                  <SidebarStatusBadges counts={countSidebarStatuses(items)} className="ml-1 mr-2" />
                )}
              </div>
              {!section.collapsed && items.length > 0 && list(withStatusBadges(items))}
            </SessionDropTarget>
          )
        })}
      {hasSessions && (
        <SessionDropTarget teamId={teamId} onDropSession={(sessionId) => drop(sessionId, null)}>
          <div className="flex items-center">
            <GroupTitle
              name={t('My Bots')}
              count={loose.count}
              collapsed={looseCollapsed}
              onToggle={() => setLooseCollapsed((value) => !value)}
            />
            {looseCollapsed && (
              <SidebarStatusBadges counts={countSidebarStatuses(loose.items)} className="mr-2" />
            )}
          </div>
          {!looseCollapsed && loose.items.length > 0 && list(withStatusBadges(loose.items))}
        </SessionDropTarget>
      )}
      <SessionDialogHost listed={listed} />
    </>
  )
}
