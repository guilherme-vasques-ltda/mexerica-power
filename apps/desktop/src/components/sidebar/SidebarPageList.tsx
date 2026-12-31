// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { UnreadDirections } from '../../mexerica/home/UnreadDirections'
import clsx from 'clsx'
import { Archive, Plus } from 'lucide-react'
import { useRef, useState } from 'react'

import { t } from '../../i18n'
import { CAPY_CAPTAIN_PAGE } from '../../mexerica/bot-bridge/capy-page'
import { PersonalCapy } from '../../mexerica/bot-bridge/PersonalCapy'
import { usePersonalCapyScope } from '../../mexerica/bot-bridge/usePersonalCapy'
import { LifecycleFilterSwitch } from '../../mexerica/conversation-lifecycle/LifecycleFilterSwitch'
import { botSubtasksOf } from '../../mexerica/home/bot-subtasks'
import { BotSessionGroups, NewSessionButton } from '../../mexerica/home/BotSessionGroups'
import { BotSubtasks } from '../../mexerica/home/BotSubtasks'
import { ProjectsSidebarSection } from '../../mexerica/projects/sidebar-section/ProjectsSidebarSection'
import { useBotSections } from '../../mexerica/home/useBotSections'
import { SkeletonReveal } from '../SkeletonReveal'
import { IconButton } from '../ui/icon-button'

import { BOTS_SECTION, foldKey, unpinnedChatItems } from './chat-sections'
import { SidebarSectionSkeleton } from './parts'
import { AddProjectButton } from './project-actions'
import { SidebarSectionList } from './sections-list'
import { SidebarBotPins } from './SidebarBotPins'
import { SidebarSectionHeading } from './SidebarSectionHeading'
import { taskPageSections } from './task-page-sections'
import { unreadSidebarItems } from './unread-task-count'
import { useTaskReflow } from './useTaskReflow'

import type { Item, Section, SidebarLifecycle } from './types'
import type { ComponentProps, UIEventHandler } from 'react'

export function SidebarPageList({
  page,
  sections,
  partial = false,
  listProps,
  onScroll,
  lifecycle,
  onOpenArchive,
  activePage = true,
  sidebarVisible = true,
}: {
  page: 0 | 1
  sections: Section[]
  /** More rows may still come: the page says it is still loading, below those it has. */
  partial?: boolean
  listProps: Omit<ComponentProps<typeof SidebarSectionList>, 'sections'>
  onScroll: UIEventHandler<HTMLElement>
  lifecycle?: SidebarLifecycle
  /** Opens the archived list; absent with nothing archived. */
  onOpenArchive?: () => void
  activePage?: boolean
  sidebarVisible?: boolean
}) {
  const taskList = useRef<HTMLElement | null>(null)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const sessions = useBotSections(listProps.scope.teamId)

  const capyScope = usePersonalCapyScope(listProps.scope.teamId, activePage)

  useTaskReflow(taskList)
  const source = sections.filter((section) =>
    page === 0 ? section.title === 'Channels' : section.title === 'Tasks',
  )
  const shown =
    page === 1
      ? taskPageSections(source.flatMap((section) => section.items))
      : sections.filter((section) => section.title === 'Channels' || section.title === 'Favorites')
  // Only a Bot or chat pins; an older Task pin stays stored but is no Bot.
  const pinned = (item: Item) =>
    Boolean((item.bot || item.channel) && listProps.favoriteMatch(item))
  const visible = shown
    .filter((section) => section.title !== 'Tasks' || section.items.length > 0)
    .map((section) => ({
      ...section,
      ...(section.title === 'Tasks' || section.title === 'Channels' ? { title: undefined } : {}),
      ...(section.title === 'Channels' && {
        items: unpinnedChatItems(section.items, pinned),
      }),
    }))
  const loading = source.some((section) => section.loading)
  const showUnreadFilter = !lifecycle?.enabled || lifecycle.filter === 'active'
  const filtered = showUnreadFilter && unreadOnly
  // Delayed and settled lists show conversations only; Projects stay on Active.
  const showProjects =
    page === 0 && !filtered && (!lifecycle?.enabled || lifecycle.filter === 'active')
  const unread = filtered
    ? unreadSidebarItems(
        sections,
        page,
        (item) => Boolean(item.active) || item.key === listProps.active,
      ).map((item) => ({ ...item, parentKey: undefined }))
    : []
  const hasItems = source.some((section) => section.items.length > 0)
  const showSessions = page === 0 && sessions.ready && !loading && hasItems
  const subtasks = page === 1 ? botSubtasksOf(sections) : []
  // Bots drops its title to hide its heading, so its row folds take back the Bots scope.
  const scoped = (fold: Pick<Section, 'title' | 'defaultCollapsed'>) =>
    page === 0 && fold.title?.startsWith('agent-session:')
      ? { ...fold, title: foldKey({ title: BOTS_SECTION }, fold.title) }
      : fold
  const props = {
    ...listProps,
    isGroupCollapsed: (section: Pick<Section, 'title' | 'defaultCollapsed'>) =>
      section.title === 'Tasks' || section.title === 'Channels'
        ? false
        : listProps.isGroupCollapsed(scoped(section)),
    toggleGroup: (section: Pick<Section, 'title' | 'defaultCollapsed'>) =>
      listProps.toggleGroup(scoped(section)),
  }
  const capyFold = { title: 'capy-captains' }
  const capy = (
    <PersonalCapy
      teamId={listProps.scope.teamId}
      active={activePage}
      current={listProps.active === CAPY_CAPTAIN_PAGE}
      onOpen={() => listProps.onSelect(CAPY_CAPTAIN_PAGE)}
      fold={{
        collapsed: listProps.isGroupCollapsed(capyFold),
        toggle: () => listProps.toggleGroup(capyFold),
      }}
    />
  )
  // Where the Bots list has sections, Capy Captains is one of them, wherever the person put it.
  const capyArranged = showSessions && activePage && capyScope.supported && !capyScope.changing
  const list = filtered ? (
    <SidebarSectionList
      {...props}
      isGroupCollapsed={() => false}
      sections={[{ items: unread, nonCollapsible: true }]}
    />
  ) : showSessions ? (
    <BotSessionGroups
      teamId={listProps.scope.teamId}
      sections={visible}
      listProps={props}
      sessions={sessions}
      pinned={{
        items: source.flatMap((section) => section.items).filter(pinned),
        unpin: listProps.toggleFavorite,
      }}
      capy={capyArranged ? capy : undefined}
    />
  ) : (
    <SidebarSectionList {...props} sections={visible} />
  )
  // The skeleton pulses until the first listing arrives, then cross-fades to the rows or the
  // empty message, so loading never reads as "nothing here".
  const content = (message: string, filled: boolean) => (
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
        <p className="px-3 py-6 text-center text-[12px] text-tertiary group-has-[[data-capy-item]]/page:hidden">
          {message}
        </p>
      )}
    </SkeletonReveal>
  )

  const heading: Section = {
    title: page === 0 ? 'Channels' : 'Tasks',
    items: [],
    nonCollapsible: true,
  }

  return (
    <div className="sidebar-page-layout flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center px-2.5 pb-1">
        <SidebarSectionHeading section={heading} collapsed={false} toggle={() => {}} />
        {showSessions && (
          <NewSessionButton teamId={listProps.scope.teamId} count={sessions.sections.length} />
        )}
        {page === 0 ? (
          source[0]?.action
        ) : (
          <div className="ml-auto flex items-center gap-1">
            <AddProjectButton teamId={listProps.scope.teamId} />
            <button
              title={t('New task')}
              aria-label={t('New task')}
              onClick={() => listProps.onSelect('team.agent')}
              className="flex size-7 items-center justify-center rounded-lg text-tertiary hover:bg-state-hover hover:text-main"
            >
              <Plus className="size-4" strokeWidth={1.8} />
            </button>
          </div>
        )}
      </div>
      {(lifecycle?.enabled || onOpenArchive) && (
        <div className="flex shrink-0 items-center px-2.5 pb-1.5">
          {lifecycle?.enabled && (
            <LifecycleFilterSwitch
              compact
              value={lifecycle.filter}
              onChange={lifecycle.setFilter}
            />
          )}
          {onOpenArchive && (
            <IconButton
              className="ms-auto"
              label={t('Archived')}
              icon={<Archive />}
              onClick={onOpenArchive}
            />
          )}
        </div>
      )}
      {showUnreadFilter && (
        <div className="flex shrink-0 px-2.5 pb-1.5">
          <div
            role="group"
            aria-label={t('Unread')}
            className="inline-flex gap-0.5 rounded-lg bg-surface-sunken p-0.5"
          >
            {[false, true].map((value) => (
              <button
                key={String(value)}
                type="button"
                aria-pressed={unreadOnly === value}
                onClick={() => setUnreadOnly(value)}
                className={clsx(
                  'rounded-md px-2 py-0.5 text-[11.5px] font-medium outline-none focus-visible:ring-1 focus-visible:ring-line-focus',
                  unreadOnly === value
                    ? 'bg-surface-raised text-main'
                    : 'text-tertiary hover:text-secondary',
                )}
              >
                {value ? t('Unread') : t('All|readFilter')}
              </button>
            ))}
          </div>
          <UnreadDirections list={taskList} />
        </div>
      )}
      <nav
        ref={taskList}
        onScroll={onScroll}
        className={clsx(
          'group/page px-2.5 pb-2',
          'flex flex-col',
          'sidebar-page-list t-scroll-fade min-h-0 flex-1 overflow-y-auto overflow-x-hidden scrollbar-thin scrollbar-overlay',
        )}
      >
        {filtered ? (
          content(t('Nothing to read'), unread.length > 0)
        ) : page === 0 ? (
          <>
            {showProjects && (
              <ProjectsSidebarSection
                teamId={listProps.scope.teamId}
                currentHref={listProps.currentHref}
                onSelect={listProps.onSelect}
                isGroupCollapsed={props.isGroupCollapsed}
                toggleGroup={props.toggleGroup}
              />
            )}
            <SidebarBotPins
              bots={source.flatMap((section) => section.items)}
              order={listProps.botPins?.order}
              onPlace={listProps.botPins?.place}
              pinned={pinned}
              toggle={listProps.toggleFavorite}
              onItemMenu={listProps.onItemMenu}
              onSelect={listProps.onSelect}
              teamId={listProps.scope.teamId}
              visible={activePage && sidebarVisible}
            >
              {!capyArranged && capy}
              {content(
                lifecycle?.enabled && lifecycle.filter !== 'active'
                  ? t('No conversations to show.')
                  : t('No Bots yet'),
                hasItems,
              )}
            </SidebarBotPins>
          </>
        ) : (
          <div className="shrink-0">
            <PersonalCapy teamId={listProps.scope.teamId} active={activePage} tasks />
            <BotSubtasks
              key={listProps.scope.teamId}
              items={subtasks}
              onSelect={listProps.onSelect}
            />
            {content(
              lifecycle?.enabled && lifecycle.filter !== 'active'
                ? t('No tasks to show.')
                : t('No tasks yet'),
              subtasks.length > 0 || shown.some((section) => section.items.length > 0),
            )}
          </div>
        )}
      </nav>
    </div>
  )
}
