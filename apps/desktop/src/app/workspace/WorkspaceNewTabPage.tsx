// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Plus, Search, Server } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'

import { api } from '../../api'
import { PageMeta } from '../../app/pageMeta'
import { useSidebarFavorites } from '../../components/sidebar/use-sidebar-favorites'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { useDockHistory } from '../../hooks/useDockHistory'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { t } from '../../i18n'
import { groupByConnectorCategory } from '../../lib/connectorCategories'
import { frecency, searchDockHistory } from '../../lib/dockHistory'
import { useWorkspaceNavItems } from '../../mexerica/projects/workspace-nav' // Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { advancedTool, searchDestinations } from '../../mexerica/workspace/destinations'
import { RUNTIME_TERMINAL_FILTER } from '../../views/TerminalView'

import { browserAddressOption } from './browserAddressOption'
import { NewTabEmptyState } from './NewTabEmptyState'
import { browsableOptions, useNewTabFolds } from './newTabFolds'
import { HistoryIcon, LauncherIcon, NewTabGroupSection, NewTabOptionRow } from './NewTabOptions'
import { useSessionDesktopItems } from './useSessionDesktopItems'

import type { Item, Section } from '../../components/sidebar/types'
import type { DockHistoryEntry } from '../../lib/dockHistory'
import type { NewTabOption } from '../../lib/launcherMatch'
import type { OptionGroup } from '../../mexerica/workspace/destinations'
import type { ReactNode } from 'react'

type Props = {
  focusSearch: boolean
  userId: string
  teamId: string
  rootIntegrations: Item[]
  loading: boolean
  currentHref: string
  scopeChipForPath?: (href: string) => { label: string; icon: ReactNode } | null
  onOpenPath?: (href: string, label: string, newTab: boolean) => void
  onOpenKey: (key: string, favoriteLabel: string | null, newTab: boolean) => void
}

export function WorkspaceNewTabPage({
  focusSearch,
  userId,
  teamId,
  rootIntegrations,
  loading,
  currentHref,
  scopeChipForPath,
  onOpenPath,
  onOpenKey,
}: Props) {
  const listId = useId()
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [now] = useState(() => Date.now())
  const searchRef = useRef<HTMLInputElement>(null)
  const { conversationId } = useWorkspaceTab()
  const history = useDockHistory(userId, teamId)
  const desktopItems = useSessionDesktopItems(teamId, conversationId)
  const folds = useNewTabFolds(teamId)

  useEffect(() => {
    if (!focusSearch) return
    const frame = window.requestAnimationFrame(() => {
      searchRef.current?.focus({ preventScroll: true })
      searchRef.current?.select()
    })

    return () => window.cancelAnimationFrame(frame)
  }, [focusSearch])

  const liveSections = useMemo<(Section & { key: string })[]>(
    () =>
      groupByConnectorCategory(rootIntegrations).map(({ category, items }) => ({
        key: category.id,
        title: category.label,
        defaultCollapsed: category.foldedAtRest,
        items,
      })),
    [rootIntegrations],
  )
  const workspaceItems = useWorkspaceNavItems(teamId).flatMap((item): Item[] =>
    item.key === 'team.terminal'
      ? [
          { ...item, label: t('Local terminal'), enabled: true },
          {
            ...item,
            key: 'team.terminal.runtime',
            label: t('Runtime terminal'),
            icon: Server,
            enabled: Boolean(conversationId && onOpenPath),
            onActivate: (newTab) =>
              onOpenPath?.(
                `/teams/${encodeURIComponent(teamId)}/terminal/${RUNTIME_TERMINAL_FILTER}`,
                t('Runtime terminal'),
                newTab,
              ),
          },
        ]
      : [{ ...item, enabled: true }],
  )
  const { favoriteItems, toggleFavorite, favoriteMatch, canFavorite } = useSidebarFavorites({
    userId,
    teamId,
    teamView: true,
    sections: [...liveSections, { items: workspaceItems }],
    currentHref,
    scopeChipForPath,
    onOpenPath,
    onOpenKey,
  })
  const itemOption = (item: Item): NewTabOption => ({
    id: item.key,
    label: item.label,
    icon: <LauncherIcon item={item} />,
    item,
    open: (newTab) =>
      item.onActivate ? item.onActivate(newTab) : onOpenKey(item.key, null, newTab),
  })
  const itemOptions = (items: Item[]) => items.filter((item) => item.enabled).map(itemOption)
  const historyOption = (entry: DockHistoryEntry, searchLabel?: string): NewTabOption => ({
    id: `history:${entry.href}`,
    label: entry.title,
    detail: new URLSearchParams(entry.href.split('?')[1]).get('url') ?? searchLabel,
    icon: <HistoryIcon />,
    fallbackMatch: true,
    frecency: frecency(entry, now),
    open: (newTab) => onOpenPath?.(entry.href, entry.title, newTab),
  })
  const recent = searchDockHistory(history, '', now).slice(0, 6)
  const groups: OptionGroup[] = [
    {
      key: 'favorites',
      title: t('Favorites'),
      favorites: true,
      options: itemOptions(
        favoriteItems.filter(
          (item) => item.key !== 'team.projects' || workspaceItems.some((w) => w.key === item.key),
        ),
      ),
    },
    { key: 'recent', title: t('Recent'), options: recent.map((entry) => historyOption(entry)) },
    {
      key: 'workspace',
      title: t('Workspace'),
      options: itemOptions(
        workspaceItems.filter((item) => !advancedTool(item) && !favoriteMatch(item)),
      ),
    },
    {
      key: 'advanced',
      title: t('Advanced'),
      defaultCollapsed: true,
      options: itemOptions([...desktopItems, ...workspaceItems.filter(advancedTool)]),
    },
    ...liveSections.map((section) => ({
      key: `connectors:${section.key}`,
      title: section.title ?? '',
      defaultCollapsed: section.defaultCollapsed,
      options: itemOptions(section.items),
    })),
  ]
  const searching = query.trim() !== ''
  const options = searching
    ? searchDestinations(
        groups,
        history,
        (entry) => historyOption(entry, t('Recent')),
        onOpenPath ? browserAddressOption(query, teamId, onOpenPath) : null,
        query,
        now,
      )
    : browsableOptions(groups, folds.isCollapsed)
  const active = Math.min(activeIndex, options.length - 1)
  const visibleGroups = groups.filter((group) => group.options.length > 0)
  const noConnectors = !searching && liveSections.length === 0

  useEffect(() => {
    document.getElementById(listId + '-' + String(active))?.scrollIntoView({ block: 'nearest' })
  }, [active, listId, searching])

  const renderRow = (option: NewTabOption, index: number, favorites?: boolean) => (
    <NewTabOptionRow
      key={option.id}
      option={option}
      index={index}
      active={index === active}
      onHover={setActiveIndex}
      id={listId + '-' + String(index)}
      tile={favorites}
      starred={!!option.item && !!favoriteMatch(option.item)}
      onToggleFavorite={
        option.item &&
        (favoriteMatch(option.item) ||
          (!option.item.onActivate &&
            (canFavorite(option.item) || workspaceItems.includes(option.item))))
          ? toggleFavorite
          : undefined
      }
    />
  )
  let groupStart = 0

  return (
    <PageMeta
      pageKey="team.new-tab"
      title={t('New tab')}
      icon={<Plus className="h-3.5 w-3.5 text-tertiary" strokeWidth={1.8} />}
    >
      <div className="h-full overflow-y-auto scrollbar-thin">
        <div className="mx-auto w-full max-w-[640px] px-4 pb-10 pt-4">
          <div className="mb-3">
            <InputGroup
              render={<label />}
              className="flex h-9 items-center gap-2.5 rounded-lg border border-line-control/70 bg-main focus-within:ring-1 focus-within:ring-line-focus px-3 transition-colors focus-within:bg-main"
            >
              <Search className="h-3.5 w-3.5 flex-shrink-0 text-tertiary" strokeWidth={1.7} />
              <InputGroupInput
                ref={searchRef}
                role="combobox"
                aria-expanded={options.length > 0}
                aria-controls={listId}
                aria-activedescendant={options[active] ? listId + '-' + String(active) : undefined}
                aria-label={t('Search destinations and browsing history')}
                onFocus={() => void api.appSelectAsciiInputSource().catch(() => {})}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault()
                    const step = event.key === 'ArrowDown' ? 1 : -1

                    setActiveIndex(Math.max(0, Math.min(options.length - 1, active + step)))
                  } else if (event.key === 'Enter' && options[active]) {
                    event.preventDefault()
                    options[active].open(event.metaKey || event.ctrlKey)
                  } else if (event.key === 'Escape' && query) {
                    event.preventDefault()
                    setQuery('')
                    setActiveIndex(0)
                  }
                }}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setActiveIndex(0)
                }}
                placeholder={t('Search destinations or history')}
                className="text-[13px] text-main placeholder:text-tertiary"
              />
            </InputGroup>
          </div>

          <div id={listId} role="listbox" aria-label={t('Destinations')}>
            {searching ? (
              <div className="space-y-0.5">
                {options.map((option, index) => renderRow(option, index))}
              </div>
            ) : (
              visibleGroups.map((group) => {
                const start = groupStart
                const collapsed = folds.isCollapsed(group)

                if (!collapsed) groupStart += group.options.length

                return (
                  <NewTabGroupSection
                    key={group.key}
                    title={group.title}
                    favorites={group.favorites}
                    count={group.options.length}
                    collapsed={collapsed}
                    onToggle={() => {
                      folds.toggle(group)
                      setActiveIndex(0)
                    }}
                  >
                    {group.options.map((option, offset) =>
                      renderRow(option, start + offset, group.favorites),
                    )}
                  </NewTabGroupSection>
                )
              })
            )}
          </div>

          <NewTabEmptyState
            loading={loading}
            empty={rootIntegrations.length === 0}
            noConnectors={noConnectors}
            searching={searching}
            noMatches={options.length === 0}
            onOpenKey={onOpenKey}
          />
        </div>
      </div>
    </PageMeta>
  )
}
