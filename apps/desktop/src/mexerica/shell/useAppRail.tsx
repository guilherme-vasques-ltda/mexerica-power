// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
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
import { useDriveBrowser } from '../drive/browser'
import { DRIVE_BROWSER } from '../drive/contract'
import { usePersonalNotesEnabled } from '../personal-notes/client'
import { MAIL_PAGE } from '../mail/page'
import { useMailState } from '../mail/queries'
import { PERSONAL_NOTES_PAGE } from '../personal-notes/contract'
import { usePersonalPeopleEnabled } from '../personal-people/client'
import { PERSONAL_PEOPLE_PAGE } from '../personal-people/contract'
import { usePersonalTasksEnabled } from '../personal-tasks/client'
import { PERSONAL_TASKS_PAGE } from '../personal-tasks/contract'
import { RESOURCE_MONITOR_PAGE } from '../resource-monitor/contract'
import { useMonitorOffer } from '../resource-monitor/useResourceMonitor'
import { SHARED_TASKS_PAGE } from '../shared-tasks/contract'
import { useSharedTaskCapability, useSharedTaskScope } from '../shared-tasks/useSharedTasks'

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
  | 'agentSessionId'
  | 'chatShown'
  | 'connectorsOpen'
  | 'onOpenMyPreferences'
  | 'onOpenSettings'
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
  const mail = useMailState({ teamId: teamId ?? '', userId })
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
  const openSession = (sessionId: string) => onSelect(`agent-session:${sessionId}`)
  const pickTab = railTabPicker({ teamView, sections: pageSections, teamId, onSelect, changePage })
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
      tabs={{ page: context.page, onPage: pickTab, counts, panels: teamView }}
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
        teamId && mail.data
          ? { active: active === MAIL_PAGE, onOpen: () => onSelect(MAIL_PAGE) }
          : undefined
      }
      plugins={
        teamId
          ? { active: active === 'team.plugins', onOpen: () => onSelect('team.plugins') }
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
      connectors={{
        open: props.connectorsOpen ?? false,
        onOpen: () => onSelect('team.integrations'),
      }}
      onOpenSettings={props.onOpenSettings}
      user={props.user}
      onOpenUserSettings={props.onOpenUserSettings}
      onLogout={props.onLogout}
      pendingInvitations={props.pendingInvitations}
      onAcceptInvitation={props.onAcceptInvitation}
      onRejectInvitation={props.onRejectInvitation}
    />
  )

  const bergaRow =
    bergaEnabled && teamId && userId ? (
      <BergaRow
        key={`${userId}:${teamId}`}
        teamId={teamId}
        userId={userId}
        chatActive={chatActive}
        pending={pending}
        onOpenSession={openSession}
        onOpenTower={() => onSelect(BERGA_TOWER_PAGE)}
        onOpenComputers={props.onOpenComputers}
      />
    ) : undefined
  const berga = <ListTop teamView={teamView} page={context.page} berga={bergaRow} />

  return { rail, berga, changePage, archive }
}
