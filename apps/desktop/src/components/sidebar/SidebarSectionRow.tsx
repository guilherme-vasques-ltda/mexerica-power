// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { memo, useMemo } from 'react'

import { setBotDetailsOpen } from '../../lib/botDetailsPanel'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'
import { favoriteSessionId } from '../../lib/sidebarPinnedChats'
import { gutterDot } from '../../lib/subAgentState'
import { SIDEBAR_ITEM_SHORTCUTS } from '../../lib/teamOverviewNav'
import { SidebarNavIcon, SidebarNavItem } from '../SidebarNavItem'
import { Kbd } from '../ui/kbd'

import { foldKey } from './chat-sections'
import { FavoriteToggle } from './favorite-toggle'
import { foldedStatus } from './folded-status'
import { NestedRowBody } from './nest-guides'
import { RowDetail } from './row-detail'
import { SessionRowSurface } from './SessionRowSurface'
import { isSidebarItemActive } from './types'

import type { Item, ItemMenuRequest, Section } from './types'
import type { Scope } from '../../types'
import type { MouseEvent } from 'react'

type SidebarSectionRowProps = {
  item: Item
  trail: boolean[]
  hasChildren: boolean
  hidden: Item[]
  sectionTitle: string | undefined
  scope: Scope
  active: string
  teamView: boolean
  newChatActive: boolean
  archiving: boolean
  favorited: boolean
  canFavoriteItem: boolean
  folded: boolean
  onToggleFavorite: (item: Item) => void
  onToggleGroup: (section: Pick<Section, 'title' | 'defaultCollapsed'>) => void
  onItemMenu: (menu: ItemMenuRequest) => void
  onSelect: (key: string) => void
  onOpenKey?: (key: string, favoriteLabel: string | null, newTab: boolean) => void
}

function foldLabel(project: boolean | undefined, folded: boolean): string {
  if (project) return folded ? t('Expand') : t('Collapse')

  return folded ? t('Show sub-tasks') : t('Hide sub-tasks')
}

export const SidebarSectionRow = memo(function SidebarSectionRow({
  item,
  trail,
  hasChildren,
  hidden,
  sectionTitle,
  scope,
  active,
  teamView,
  newChatActive,
  archiving,
  favorited,
  canFavoriteItem,
  folded,
  onToggleFavorite,
  onToggleGroup,
  onItemMenu,
  onSelect,
  onOpenKey,
}: SidebarSectionRowProps) {
  const Icon = item.icon
  const isActive =
    item.enabled &&
    (item.key === 'team.agent'
      ? newChatActive
      : item.active ||
        isSidebarItemActive(scope, active, item.key) ||
        // A folded parent stands in for the open thread it hides.
        hidden.some((row) => row.active))
  const rowSessionId = item.key.startsWith('agent-session:')
    ? item.key.slice('agent-session:'.length)
    : null
  // Same gate as the context menu: team-level, enabled rows only.
  const shortcut = SIDEBAR_ITEM_SHORTCUTS[item.key]
  const chatRow = favoriteSessionId({ key: item.key, href: item.href }) !== null
  // Bots read as a chat list (name over latest message); Tasks as on main.
  const twoLine = chatRow && !item.task
  const bot = twoLine || Boolean(item.botNested)
  const pin = item.bot || item.botChannelOf ? 'bot' : item.channel ? 'chat' : undefined
  const dot = gutterDot(item, hidden)
  const hiddenStatus = foldedStatus(hidden)
  const handleToggleFavorite = useStableCallback(() => onToggleFavorite(item))
  const handleToggleFold = useStableCallback(() =>
    onToggleGroup({ title: foldKey({ title: sectionTitle }, item.key) }),
  )
  const handleClick = useStableCallback((event: MouseEvent<HTMLButtonElement>) => {
    if (!item.enabled) return
    item.onPress?.()
    // cmd/ctrl-click opens beside the current page, as it does
    // everywhere else; a plain click still navigates in place.
    const newTab = event.metaKey || event.ctrlKey

    if (!newTab && item.active && item.botChannelOf && !item.onActivate) {
      setBotDetailsOpen(item.botChannelOf, true)

      return
    }
    if (item.onActivate) item.onActivate(newTab)
    else if (newTab && onOpenKey) onOpenKey(item.key, null, true)
    else onSelect(item.key)
  })
  const hasContextMenu = canFavoriteItem || (teamView && Boolean(rowSessionId))
  const handleContextMenu = useStableCallback((e: MouseEvent) => {
    e.preventDefault()
    onItemMenu({ x: e.clientX, y: e.clientY, item })
  })
  const leading = useMemo(
    () => item.iconNode ?? (Icon ? <SidebarNavIcon icon={Icon} /> : null),
    [Icon, item.iconNode],
  )
  const favoriteToggle = useMemo(
    () =>
      canFavoriteItem ? (
        <FavoriteToggle
          pin={pin}
          favorited={favorited}
          label={item.label}
          onToggle={handleToggleFavorite}
        />
      ) : null,
    [canFavoriteItem, pin, favorited, item.label, handleToggleFavorite],
  )
  const foldToggle = useMemo(
    () =>
      hasChildren ? (
        <span
          role="button"
          aria-label={foldLabel(item.project, folded)}
          title={foldLabel(item.project, folded)}
          onClick={(e) => {
            e.stopPropagation()
            handleToggleFold()
          }}
          className={clsx(
            'flex-shrink-0 items-center justify-center w-5 h-5 rounded text-primary/[.28] hover:text-main hover:bg-[var(--sidebar-overlay-hover)]',
            // Hidden controls take no width; folded rows keep their disclosure visible.
            folded
              ? 'inline-flex'
              : 'hidden group-hover:inline-flex group-focus-within:inline-flex',
          )}
        >
          {folded ? (
            <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.8} />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.8} />
          )}
        </span>
      ) : null,
    [hasChildren, item.project, folded, handleToggleFold],
  )
  const trailing = useMemo(
    () =>
      hiddenStatus != null ? (
        <>
          {item.trailing}
          {hiddenStatus}
        </>
      ) : (
        item.trailing
      ),
    [item.trailing, hiddenStatus],
  )
  const hoverActions = useMemo(
    () =>
      shortcut || favoriteToggle || item.actions ? (
        <>
          {shortcut && <Kbd combo={shortcut} className="pointer-events-none" />}
          {favoriteToggle}
          {item.actions}
        </>
      ) : undefined,
    [shortcut, favoriteToggle, item.actions],
  )

  const row = (
    <SessionRowSurface
      item={item}
      active={isActive}
      onOpenKey={onOpenKey}
      onSelect={onSelect}
      sessionId={rowSessionId}
      teamId={scope.teamId}
      revealDetail={Boolean(item.description)}
      onContextMenu={hasContextMenu ? handleContextMenu : undefined}
    >
      <SidebarNavItem
        active={isActive}
        twoLine={twoLine}
        sharedBackground={Boolean(item.description)}
        disabled={!item.enabled}
        navigateOnRelease={Boolean(rowSessionId)}
        onClick={handleClick}
        label={item.label}
        preview={twoLine ? (item.previewNode ?? item.preview) : undefined}
        time={twoLine ? item.time : undefined}
        animateLabel={chatRow}
        note={
          item.hasDraft && dot !== 'waiting' ? (
            <>
              {item.note}
              <span className="ms-1 text-[11px] text-tertiary">{t('Draft')}</span>
            </>
          ) : (
            item.note
          )
        }
        trailing={trailing}
        edge={foldToggle}
        hoverActions={hoverActions}
        icon={leading}
        revealDetail={Boolean(item.description)}
        dot={dot}
      />
      <RowDetail item={item} />
    </SessionRowSurface>
  )

  // Chat rows collapse out (t-collapse, grid-rows) while an
  // archive is in flight; other rows render flat.
  // Keyed by item.key, not index: the list shrinks when an
  // archive lands, and positional keys would hand the removed
  // row's data-open state to its neighbor, replaying a bogus
  // collapse.
  return rowSessionId ? (
    <div
      data-task-reflow-key={item.key}
      className={clsx(
        't-collapse t-sidebar-session t-stagger relative transition-opacity duration-150',
        item.taskDivider && 'mt-2 border-t border-line-control/60 pt-2',
        twoLine && '[--sidebar-row-height:70px]',
        archiving ? 'is-hiding' : 'is-shown',
      )}
      title={item.task && !item.bot && item.taskState === 'working' ? t('Working') : undefined}
      data-open={archiving ? 'false' : 'true'}
    >
      <NestedRowBody trail={trail} expanded={hasChildren && !folded} bot={bot}>
        {row}
      </NestedRowBody>
    </div>
  ) : (
    <div
      data-task-reflow-key={item.project ? item.key : undefined}
      className={clsx(
        item.indented && 't-stagger is-shown relative',
        item.taskDivider && 'mt-2 border-t border-line-control/60 pt-2',
      )}
    >
      {item.indented ? (
        <NestedRowBody trail={trail} expanded={hasChildren && !folded}>
          {row}
        </NestedRowBody>
      ) : (
        row
      )}
    </div>
  )
})
