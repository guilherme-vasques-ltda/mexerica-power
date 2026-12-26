// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useContext } from 'react'
import { setSidebarMode } from '../../components/sidebar/sidebarModeStore'
import { BergaActions } from '../berga/BergaActions'
import { CompanionContext } from '../berga/companion'
import { withChatSections } from '../../components/sidebar/chat-sections'
import { teamSections } from '../../components/sidebar/sections-services'
import { useSidebarModeNavigation } from '../../components/sidebar/useSidebarModeNavigation'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import { isDrivePage, isFullWidthTeamPage } from '../../lib/teamOverviewNav'
import { BergaRail } from '../berga/BergaRail'
import { BergaRow } from '../berga/BergaRow'
import { BERGA_TOWER_PAGE } from '../berga/page'
import { useBergaAttention, useBergaEnabled, useBergaPending } from '../berga/queries'
import { useBergaSession } from '../berga/shell'
import { useHiddenAreas } from '../areas/visibility'
import { catalogTabOf } from '../catalog-hub/tabs'
import { useDriveBrowser } from '../drive/browser'
import { DRIVE_BROWSER } from '../drive/contract'
import { usePersonalNotesEnabled } from '../personal-notes/client'
import { MAIL_PAGE } from '../mail/page'
import { useMailEntry } from '../mail/use-mail-entry'
import { PERSONAL_NOTES_PAGE } from '../personal-notes/contract'
import { usePersonalPeopleEnabled } from '../personal-people/client'
import { PERSONAL_PEOPLE_PAGE } from '../personal-people/contract'
import { usePersonalTasksEnabled } from '../personal-tasks/client'
import { PERSONAL_TASKS_PAGE } from '../personal-tasks/contract'
import { RESOURCE_MONITOR_PAGE } from '../resource-monitor/contract'
import { useMonitorOffer } from '../resource-monitor/useResourceMonitor'
import { SHARED_TASKS_PAGE } from '../shared-tasks/contract'
import { useSharedTaskCapability, useSharedTaskScope } from '../shared-tasks/useSharedTasks'

import { TeamFooter } from './TeamFooter'
import { AppRail } from './AppRail'
import { ListTop } from './AreaTitle'
import { railTabPicker } from './railActions'
import { useSidebarArchive } from './useSidebarArchive'
import { useSidebarCounts } from './useSidebarCounts'

import type { SidebarSectionList } from '../../components/sidebar/sections-list'
import type { SidebarPage } from '../../components/sidebar/swipe-gesture'
import type { Item, Section, SidebarProps } from '../../components/sidebar/types'
import type { ComponentProps } from 'react'

type RailContext = {
  /** The team's own list is showing, not a cloud account, cluster, Grafana or repository. */
  teamView: boolean
  /** The sections the list shows. */
  sections: Section[]
  /** The team's chats, for the tabs' counts while a scope is open. */
  chatItems: Item[] | undefined
  openBot: (botId: string) => void
  projectRows: (tasks: Item[]) => Item[]
  listProps: Omit<ComponentProps<typeof SidebarSectionList>, 'sections'>
  page: SidebarPage
  /** Stores the page shown (`useSidebarMode`). */
  onPage: (page: SidebarPage) => void
  /** The list is collapsed and not peeking: nothing of it is on screen. */
  listHidden: boolean
}

/** What the rail reads from the sidebar's props. */
export type RailSidebarProps = Pick<
  SidebarProps,
  | 'scope'
  | 'active'
  | 'onSelect'
  | 'onSearch'
  | 'agentSessionId'
  | 'chatShown'
  | 'connectorsOpen'
  | 'onOpenMyPreferences'
  | 'onOpenComputers'
  | 'onOpenShortcutsHelp'
  | 'user'
  | 'onOpenUserSettings'
  | 'onLogout'
  | 'pendingInvitations'
  | 'onAcceptInvitation'
  | 'onRejectInvitation'
> & { onOpenPath: SidebarProps['onOpenPath'] }

/**
 * Everything the icon rail shares with the list: the tabs' counts and the Dock
 * badge, the page navigation a tab press and a swipe both use, and the archived
 * list. Returns the rail to draw and what the pages need.
 */
export function useAppRail(props: RailSidebarProps, context: RailContext) {
  const { scope, active, onSelect } = props
  const companion = useContext(CompanionContext)
  const { teamView, listProps } = context
  const teamId = scope.teamId
  // In an open scope the list shows that scope; the tabs still count the team's chats.
  const pageSections = teamView
    ? context.sections
    : withChatSections(
        teamSections(undefined, false, context.chatItems),
        context.openBot,
        context.projectRows,
      )
  const sharedTaskScope = useSharedTaskScope(teamId)
  const sharedTaskCapability = useSharedTaskCapability(sharedTaskScope)
  const bergaEnabled = useBergaEnabled(teamId)
  const userId = useCurrentUser()?.id ?? ''
  const { available: driveAvailable } = useDriveBrowser(teamId ?? '', userId)
  const resourceMonitor = useMonitorOffer(teamId ? userId : '')
  const mail = useMailEntry({ teamId: teamId ?? '', userId })
  const personalTasks = usePersonalTasksEnabled(teamId, userId)
  const peopleEnabled = usePersonalPeopleEnabled(teamId ?? '', userId)
  const notesEnabled = usePersonalNotesEnabled(teamId ?? '', userId)
  const hiddenAreas = useHiddenAreas(userId)
  const bergaSession = useBergaSession(teamId ?? '', userId)
  const attention = useBergaAttention(teamId ?? '', userId, bergaEnabled && Boolean(userId))
  const pending = useBergaPending(teamId ?? '', userId, bergaEnabled && Boolean(userId))
  const counts = useSidebarCounts(pageSections, teamId)
  const changePage = useSidebarModeNavigation(context.onPage, pageSections, listProps)
  const archive = useSidebarArchive(teamId, teamView && !isFullWidthTeamPage(active))
  // From an open scope, at any depth, a tab goes back to the team's list on that page.
  const chatActive =
    props.chatShown !== false && Boolean(bergaSession) && props.agentSessionId === bergaSession
  const beside = Boolean(
    companion && !chatActive && (props.agentSessionId || props.chatShown === false),
  )
  const openSession = (sessionId: string) => {
    if (beside && companion) companion.show('chat', sessionId)
    else {
      setSidebarMode(teamId, 0)
      onSelect(`agent-session:${sessionId}`)
    }
  }
  const pickTab = railTabPicker({ teamView, sections: pageSections, teamId, onSelect, changePage })
  const tabs = { page: context.page, onPage: pickTab, counts, panels: teamView }
  const navigation =
    !teamView || isFullWidthTeamPage(active) ? 'apps' : context.listHidden ? 'rail' : 'footer'
  const footer =
    navigation === 'footer' ? (
      <TeamFooter
        tabs={tabs}
        onAutomations={hiddenAreas.has('agenda') ? undefined : () => onSelect('team.schedule')}
      />
    ) : null
  const rail = (
    <AppRail
      berga={
        bergaEnabled && teamId && userId ? (
          <BergaRail
            key={`${userId}:${teamId}`}
            teamId={teamId}
            userId={userId}
            botsActive={teamView && context.page === 0 && !isFullWidthTeamPage(active)}
            onOpenBots={() => pickTab(0)}
            onOpenComputers={props.onOpenComputers}
            urgent={attention.urgent}
            focus={attention.focus}
          />
        ) : undefined
      }
      tabs={tabs}
      teamNavigation={navigation}
      onSearch={props.onSearch}
      skybergaTeam={teamId ?? undefined}
      stats={{ teamId, active, agentSessionId: props.agentSessionId ?? null, onSelect }}
      drive={
        driveAvailable && teamId && props.onOpenPath
          ? {
              active: isDrivePage(active),
              onOpen: () => {
                const page = emptyNavigation({ kind: 'team', teamId }, 'team.drive', {
                  filter: DRIVE_BROWSER,
                })

                props.onOpenPath?.(pageLocationForNavigation(page).href, t('Drive'), false)
              },
            }
          : undefined
      }
      calendar={
        hiddenAreas.has('agenda')
          ? undefined
          : { active: active === 'team.schedule', onOpen: () => onSelect('team.schedule') }
      }
      sharedTasks={
        sharedTaskCapability.data
          ? { active: active === SHARED_TASKS_PAGE, onOpen: () => onSelect(SHARED_TASKS_PAGE) }
          : undefined
      }
      personalTasks={
        personalTasks && !hiddenAreas.has('tasks')
          ? { active: active === PERSONAL_TASKS_PAGE, onOpen: () => onSelect(PERSONAL_TASKS_PAGE) }
          : undefined
      }
      people={
        peopleEnabled && !hiddenAreas.has('people')
          ? {
              active: active === PERSONAL_PEOPLE_PAGE,
              onOpen: () => onSelect(PERSONAL_PEOPLE_PAGE),
            }
          : undefined
      }
      notes={
        notesEnabled && !hiddenAreas.has('notes')
          ? { active: active === PERSONAL_NOTES_PAGE, onOpen: () => onSelect(PERSONAL_NOTES_PAGE) }
          : undefined
      }
      mail={
        teamId && mail
          ? { ...mail, active: active === MAIL_PAGE, onOpen: () => onSelect(MAIL_PAGE) }
          : undefined
      }
      resourceMonitor={
        teamId && resourceMonitor.data
          ? {
              active: active === RESOURCE_MONITOR_PAGE,
              onOpen: () => onSelect(RESOURCE_MONITOR_PAGE),
            }
          : undefined
      }
      catalog={{
        active: Boolean(props.connectorsOpen) || catalogTabOf(active) !== null,
        onOpen: () => onSelect('team.integrations'),
      }}
      user={props.user}
      onOpenUserSettings={props.onOpenUserSettings}
      onLogout={props.onLogout}
      pendingInvitations={props.pendingInvitations}
      onAcceptInvitation={props.onAcceptInvitation}
      onRejectInvitation={props.onRejectInvitation}
    />
  )

  const row =
    bergaEnabled && teamId && userId
      ? {
          teamId,
          userId,
          chatActive,
          pending,
          beside,
          onCollapse: companion?.visible ? companion.close : undefined,
          onOpenSession: openSession,
          onOpenTower: () => {
            if (companion && !chatActive && active !== BERGA_TOWER_PAGE) companion.show('tower')
            else onSelect(BERGA_TOWER_PAGE)
          },
          onOpenComputers: props.onOpenComputers,
        }
      : undefined
  const bergaRow = row && <BergaRow key={JSON.stringify([userId, teamId])} {...row} />
  const actions = row && (
    <BergaActions row={row} shortcut={!teamView || context.page !== 0 || context.listHidden} />
  )
  const berga = <ListTop teamView={teamView} page={context.page} berga={bergaRow} />

  return { rail, berga, changePage, archive, footer, actions }
}
