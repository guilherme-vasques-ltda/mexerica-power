// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'

import { SIDEBAR_GROUP_GAP_CLASS, SIDEBAR_GROUP_ITEMS_CLASS } from '../SidebarNavItem'

import { BotsDropZone } from './bot-drop'
import { BOTS_SECTION, sectionFolds } from './chat-sections'
import { NestedRowBody } from './nest-guides'
import { SidebarSectionSkeleton } from './parts'
import { SidebarSectionHeading } from './SidebarSectionHeading'
import { SidebarSectionRow } from './SidebarSectionRow'

import type { Item, ItemMenuRequest, Section } from './types'
import type { SidebarFavorite } from '../../lib/sidebarFavorites'
import type { Scope } from '../../types'

type SectionListProps = {
  botPins?: { order: string[]; place: (item: Item, before: Item | null) => void }
  sections: Section[]
  scope: Scope
  active: string
  teamView: boolean
  newChatActive: boolean
  archivingIds: ReadonlySet<string>
  isGroupCollapsed: (section: Pick<Section, 'title' | 'defaultCollapsed'>) => boolean
  toggleGroup: (section: Pick<Section, 'title' | 'defaultCollapsed'>) => void
  favoriteMatch: (item: Item) => SidebarFavorite | undefined
  canFavorite: (item: Item) => boolean
  toggleFavorite: (item: Item) => void
  onItemMenu: (menu: ItemMenuRequest) => void
  onSelect: (key: string) => void
  onOpenKey?: (key: string, favoriteLabel: string | null, newTab: boolean) => void
  /** The page open in the main area, for marking the project it belongs to. */
  currentHref?: string | null
}

export function SidebarSectionList({
  sections,
  scope,
  active,
  teamView,
  newChatActive,
  archivingIds,
  isGroupCollapsed,
  toggleGroup,
  favoriteMatch,
  canFavorite,
  toggleFavorite,
  onItemMenu,
  onSelect,
  onOpenKey,
}: SectionListProps) {
  return (
    <>
      {sections.map((section, idx) => {
        const fold = sectionFolds(section, isGroupCollapsed, toggleGroup)

        return (
          <BotsDropZone
            key={idx}
            // A Task dropped on Bots becomes a Bot.
            enabled={section.title === BOTS_SECTION}
            teamId={scope.teamId}
            className={clsx(
              'transition-[margin-bottom] duration-[280ms]',
              section.separator && 'mt-2 pt-2',
              section.compact
                ? 'mb-0'
                : isGroupCollapsed(section)
                  ? 'mb-1'
                  : SIDEBAR_GROUP_GAP_CLASS,
            )}
          >
            {(dropSlot) => (
              <>
                {section.title && (
                  <div className="flex items-center">
                    <SidebarSectionHeading
                      section={section}
                      collapsed={isGroupCollapsed(section)}
                      toggle={() => toggleGroup(section)}
                    />
                    {section.action}
                  </div>
                )}
                {dropSlot}
                <div
                  className="t-collapse"
                  data-open={isGroupCollapsed(section) ? 'false' : 'true'}
                >
                  <div className="t-collapse-inner">
                    <div
                      className={clsx(
                        SIDEBAR_GROUP_ITEMS_CLASS,
                        't-panel-slide [--panel-translate-y:8px]',
                      )}
                      data-open="true"
                    >
                      {section.loading ? (
                        <SidebarSectionSkeleton />
                      ) : (
                        fold.nest().map(({ item, trail, hasChildren, hidden }) => {
                          if (item.node)
                            return (
                              <div
                                key={item.key}
                                className="t-stagger is-shown relative"
                                data-ph-mask=""
                              >
                                <NestedRowBody trail={trail} expanded={false}>
                                  <div className="ps-3">{item.node}</div>
                                </NestedRowBody>
                              </div>
                            )
                          const rowSessionId = item.key.startsWith('agent-session:')
                            ? item.key.slice('agent-session:'.length)
                            : null

                          return (
                            <SidebarSectionRow
                              key={item.key}
                              item={item}
                              trail={trail}
                              hasChildren={hasChildren}
                              hidden={hidden}
                              sectionTitle={section.title}
                              scope={scope}
                              active={active}
                              teamView={teamView}
                              newChatActive={newChatActive}
                              archiving={Boolean(rowSessionId && archivingIds.has(rowSessionId))}
                              favorited={Boolean(favoriteMatch(item))}
                              canFavoriteItem={canFavorite(item)}
                              folded={hasChildren && fold.folded(item.key)}
                              onToggleFavorite={toggleFavorite}
                              onToggleGroup={toggleGroup}
                              onItemMenu={onItemMenu}
                              onSelect={onSelect}
                              onOpenKey={onOpenKey}
                            />
                          )
                        })
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
          </BotsDropZone>
        )
      })}
    </>
  )
}
