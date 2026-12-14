import clsx from 'clsx'
import { ChevronDown, ChevronRight, FolderPlus, MoreHorizontal, X } from 'lucide-react'
import { useState } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage'
import { SidebarSectionList } from '../../components/sidebar/sections-list'
import { SIDEBAR_GROUP_TITLE_CLASS } from '../../components/SidebarNavItem'
import { IconButton } from '../../components/ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'

import { MAX_SECTIONS, groupBots, rootSessionIds, rowSessionId } from './sections'
import { SessionDialogHost } from './SessionDialogHost'
import { openSessionDialog } from './sessionDialogs'
import { SessionDropTarget } from './SessionDropTarget'

import type { BotSection, BotSectionsEdit } from './sections'
import type { Item, Section } from '../../components/sidebar/types'
import type { ComponentProps } from 'react'

type ListProps = Omit<ComponentProps<typeof SidebarSectionList>, 'sections'>

const hintKey = (teamId: string) => `mexerica.sessions.hint.${teamId}`

const HEADER = clsx(SIDEBAR_GROUP_TITLE_CLASS, 'flex min-w-0 flex-1 items-center gap-1.5')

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
      className={clsx(HEADER, 'text-left hover:text-secondary')}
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

function Hint({ teamId }: { teamId: string }) {
  const [shown, setShown] = useState(() => readLocalStorage(hintKey(teamId)) !== 'dismissed')

  if (!shown) return null

  return (
    <div className="mx-0.5 mb-2 flex items-start gap-2 rounded-xl border border-line-control/60 bg-surface-sunken px-3 py-2 text-[12.5px] leading-snug text-secondary">
      <p className="min-w-0 flex-1">
        {t("Drag a Bot onto a Session. Click a Session's name to open or close it.")}
      </p>
      <IconButton
        label={t('Close')}
        size="sm"
        icon={<X strokeWidth={1.8} />}
        onClick={() => {
          writeLocalStorage(hintKey(teamId), 'dismissed')
          setShown(false)
        }}
      />
    </div>
  )
}

/**
 * The Bots list grouped into the person's Sessions (MEP-413), as the phone shows it: each Session
 * with its Bots, then "No session". A Bot's row is dragged onto a Session or onto "No session";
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

  return (
    <>
      {others.length > 0 && <SidebarSectionList {...listProps} sections={others} />}
      <div className="flex items-center justify-end pb-1">
        {sessions.sections.length < MAX_SECTIONS && (
          <button
            type="button"
            onClick={() => openSessionDialog({ kind: 'create', teamId })}
            className="titlebar-no-drag flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12.5px] text-tertiary outline-none hover:bg-state-hover hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus"
          >
            <FolderPlus className="size-3.5" strokeWidth={1.8} aria-hidden />
            {t('New Session')}
          </button>
        )}
      </div>
      {hasSessions && <Hint teamId={teamId} />}
      {!hasSessions && list(bots)}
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
              className="mb-1"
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
              </div>
              {!section.collapsed &&
                (items.length > 0 ? (
                  list(items)
                ) : (
                  <p className="mx-0.5 mb-1 flex h-14 items-center justify-center rounded-xl border border-dashed border-line-control text-[12.5px] text-tertiary">
                    {t('Drag Bots here')}
                  </p>
                ))}
            </SessionDropTarget>
          )
        })}
      {hasSessions && (
        <SessionDropTarget
          teamId={teamId}
          className="mb-1"
          onDropSession={(sessionId) => drop(sessionId, null)}
        >
          <div className="flex items-center">
            <GroupTitle
              name={t('No session')}
              count={loose.count}
              collapsed={looseCollapsed}
              onToggle={() => setLooseCollapsed((value) => !value)}
            />
          </div>
          {!looseCollapsed && loose.items.length > 0 && list(loose.items)}
        </SessionDropTarget>
      )}
      <SessionDialogHost listed={listed} />
    </>
  )
}
