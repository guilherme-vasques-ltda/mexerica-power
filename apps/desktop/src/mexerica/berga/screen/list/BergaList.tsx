import { FolderPlus } from 'lucide-react'
import { useRef, useState } from 'react'

import {
  BOTS_SECTION,
  foldKey,
  unpinnedChatItems,
} from '../../../../components/sidebar/chat-sections'
import { NewChatButton } from '../../../../components/sidebar/NewChatButton'
import { SidebarSectionSkeleton } from '../../../../components/sidebar/parts'
import { SidebarSectionList } from '../../../../components/sidebar/sections-list'
import { SidebarBotPins } from '../../../../components/sidebar/SidebarBotPins'
import { unreadSidebarItems } from '../../../../components/sidebar/unread-task-count'
import { useTaskReflow } from '../../../../components/sidebar/useTaskReflow'
import { SkeletonReveal } from '../../../../components/SkeletonReveal'
import { MenuItem } from '../../../../components/ui/menu'
import { t } from '../../../../i18n'
import { CAPY_CAPTAIN_PAGE } from '../../../bot-bridge/capy-page'
import { PersonalCapy } from '../../../bot-bridge/PersonalCapy'
import { usePersonalCapyScope } from '../../../bot-bridge/usePersonalCapy'
import { ChannelsSection } from '../../../channels/section/ChannelsSection'
import { BotSessionGroups } from '../../../home/BotSessionGroups'
import { MAX_SECTIONS } from '../../../home/sections'
import { openSessionDialog } from '../../../home/sessionDialogs'
import { UnreadDirections } from '../../../home/UnreadDirections'
import { useBotSections } from '../../../home/useBotSections'
import { ProjectsSidebarSection } from '../../../projects/sidebar-section/ProjectsSidebarSection'

import { AgentsTitle } from './AgentsTitle'
import { useChannelRows } from './useChannelRows'
import './list.css'

import type { AgentConversation } from '../../../../api'
import type { SidebarPageList } from '../../../../components/sidebar/SidebarPageList'
import type { Item, Section } from '../../../../components/sidebar/types'
import type { ComponentProps } from 'react'

export type BergaListData = {
  sessions: AgentConversation[]
  /** The conversation on screen. */
  openId: string | null
}

type Fold = Pick<Section, 'title' | 'defaultCollapsed'>

const AGENTS = { title: 'agents-sidebar' }
const CHANNELS = { title: 'channels-sidebar' }
const CAPTAINS = { title: 'capy-captains' }

/** The Conversations of Berga's new screen: Agents, Channels and Projects, one under the other. */
export function BergaList({
  sessions,
  openId,
  sections,
  partial = false,
  listProps,
  onScroll,
  lifecycle,
  onOpenArchive,
  activePage = true,
  sidebarVisible = true,
}: BergaListData & Omit<ComponentProps<typeof SidebarPageList>, 'page'>) {
  const teamId = listProps.scope.teamId
  const scroller = useRef<HTMLElement | null>(null)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const folders = useBotSections(teamId)
  const capyScope = usePersonalCapyScope(teamId, activePage)
  const { onSelect, onItemMenu, favoriteMatch } = listProps
  const { channels, keys, onMenu } = useChannelRows({
    teamId,
    sessions,
    lifecycle,
    openId,
    onItemMenu,
  })

  useTaskReflow(scroller)
  const own = sections
    .filter(({ title }) => title === BOTS_SECTION || title === 'Favorites')
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => !keys.has(item.key)),
    }))
  const source = own.filter(({ title }) => title === BOTS_SECTION)
  const agents = source.flatMap((section) => section.items)
  const loading = source.some((section) => section.loading)
  const pinned = (item: Item) => Boolean((item.bot || item.channel) && favoriteMatch(item))
  const visible = own.map((section) =>
    section.title === BOTS_SECTION
      ? { ...section, title: undefined, items: unpinnedChatItems(section.items, pinned) }
      : section,
  )
  const active = !lifecycle?.enabled || lifecycle.filter === 'active'
  const filtered = active && unreadOnly
  const collapsed = listProps.isGroupCollapsed(AGENTS)
  const unread = filtered
    ? unreadSidebarItems(
        own,
        0,
        (item) => Boolean(item.active) || item.key === listProps.active,
      ).map((item) => ({ ...item, parentKey: undefined }))
    : []
  const foldered = folders.ready && !loading && agents.length > 0
  // The Agents have no title here, so their rows' folds take back the scope they are kept under.
  const scoped = (fold: Fold) =>
    fold.title?.startsWith('agent-session:')
      ? { ...fold, title: foldKey({ title: BOTS_SECTION }, fold.title) }
      : fold
  const props = {
    ...listProps,
    isGroupCollapsed: (fold: Fold) => listProps.isGroupCollapsed(scoped(fold)),
    toggleGroup: (fold: Fold) => listProps.toggleGroup(scoped(fold)),
  }
  const capy = (
    <PersonalCapy
      teamId={teamId}
      active={activePage}
      current={listProps.active === CAPY_CAPTAIN_PAGE}
      onOpen={() => onSelect(CAPY_CAPTAIN_PAGE)}
      fold={{
        collapsed: listProps.isGroupCollapsed(CAPTAINS),
        toggle: () => listProps.toggleGroup(CAPTAINS),
      }}
    />
  )
  const capyArranged = foldered && activePage && capyScope.supported && !capyScope.changing
  const list = filtered ? (
    <SidebarSectionList
      {...props}
      isGroupCollapsed={() => false}
      sections={[{ items: unread, nonCollapsible: true }]}
    />
  ) : foldered ? (
    <BotSessionGroups
      teamId={teamId}
      sections={visible}
      listProps={props}
      sessions={folders}
      pinned={{ items: agents.filter(pinned), unpin: listProps.toggleFavorite }}
      capy={capyArranged ? capy : undefined}
    />
  ) : (
    <SidebarSectionList {...props} sections={visible} />
  )
  const filled = filtered ? unread.length > 0 : agents.length > 0
  const empty = filtered
    ? t('Nothing to read')
    : active
      ? t('No Bots yet')
      : t('No conversations to show.')
  const content = (
    <SkeletonReveal
      className="t-sidebar-section-reveal"
      ready={!loading && (filled || !partial)}
      skeleton={<SidebarSectionSkeleton />}
    >
      {filled ? (
        <>
          {list}
          {partial && <SidebarSectionSkeleton />}
        </>
      ) : (
        <p className="px-2 py-1 text-[12px] text-tertiary group-has-[[data-capy-item]]/page:hidden">
          {empty}
        </p>
      )}
    </SkeletonReveal>
  )
  const open = (sessionId: string) => onSelect(`agent-session:${sessionId}`)

  return (
    <div className="sidebar-page-layout relative flex h-full min-h-0 flex-col" data-berga-list="">
      <nav
        ref={scroller}
        onScroll={onScroll}
        className="group/page sidebar-page-list t-scroll-fade flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-2.5 pb-2 pt-1 scrollbar-thin scrollbar-overlay"
      >
        <section data-berga-agents="">
          <AgentsTitle
            filter={lifecycle?.enabled ? lifecycle.filter : undefined}
            onFilter={lifecycle?.setFilter}
            unreadOnly={filtered}
            onUnreadOnly={active ? setUnreadOnly : undefined}
            onOpenArchive={onOpenArchive}
            collapsed={collapsed}
            onToggle={() => listProps.toggleGroup(AGENTS)}
            news={collapsed && unreadSidebarItems(own, 0).length > 0}
            add={
              <NewChatButton
                teamId={teamId}
                onCreated={open}
                agentsMenu={
                  foldered && folders.sections.length < MAX_SECTIONS ? (
                    <MenuItem
                      icon={<FolderPlus className="size-3.5" />}
                      onClick={() => openSessionDialog({ kind: 'create', teamId })}
                    >
                      {t('New Session')}
                    </MenuItem>
                  ) : null
                }
              />
            }
          />
          {collapsed ? null : filtered ? (
            content
          ) : (
            <SidebarBotPins
              bots={agents}
              order={listProps.botPins?.order}
              onPlace={listProps.botPins?.place}
              pinned={pinned}
              toggle={listProps.toggleFavorite}
              onItemMenu={onItemMenu}
              onSelect={onSelect}
              teamId={teamId}
              visible={activePage && sidebarVisible}
            >
              {!capyArranged && capy}
              {content}
            </SidebarBotPins>
          )}
        </section>
        <ChannelsSection
          teamId={teamId}
          conversations={channels}
          openId={openId}
          onOpen={open}
          onMenu={onMenu}
          pinned={
            new Set(
              sections
                .flatMap((section) => section.items)
                .filter((item) => keys.has(item.key) && favoriteMatch(item))
                .map((item) => item.key.slice('agent-session:'.length)),
            )
          }
          collapsed={listProps.isGroupCollapsed(CHANNELS)}
          onToggle={() => listProps.toggleGroup(CHANNELS)}
        />
        <div data-berga-projects="">
          <ProjectsSidebarSection
            teamId={teamId}
            currentHref={listProps.currentHref}
            onSelect={onSelect}
            isGroupCollapsed={listProps.isGroupCollapsed}
            toggleGroup={listProps.toggleGroup}
          />
        </div>
      </nav>
      <div className="absolute bottom-2 end-3 rounded-lg bg-surface-raised shadow-[shadow:var(--surface-shadow)] empty:hidden">
        <UnreadDirections list={scroller} />
      </div>
    </div>
  )
}
