// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../i18n'

import { AreaGate } from './areas/AreaOff'
import { CAPY_CAPTAIN_PAGE } from './bot-bridge/capy-page'
import { CapyCaptainPage } from './bot-bridge/CapyCaptainPage'
import { ConnectorsPage } from './connectors/ConnectorsPage'
import { MAIL_PAGE } from './mail/page'
import { MailPage } from './mail/MailPage'
import { notesScope } from './personal-notes/client'
import { PERSONAL_NOTES_PAGE } from './personal-notes/contract'
import { PersonalNotesPage } from './personal-notes/PersonalNotesPage'
import { peopleScope } from './personal-people/client'
import { PERSONAL_PEOPLE_PAGE } from './personal-people/contract'
import { PersonalPeoplePage } from './personal-people/PersonalPeoplePage'
import { PERSONAL_TASKS_PAGE } from './personal-tasks/contract'
import { CatalogHub } from './catalog-hub/CatalogHub'
import { catalogTabOf } from './catalog-hub/tabs'
import { isProjectListPage, projectPageOf } from './projects/project-page'
import { ProjectManagement } from './projects/ProjectManagement'
import { ProjectPage } from './projects/ProjectPage'
import { CorrectionsPage } from './projects-area/deliverables/CorrectionsPage'
import { DeliverableHistoryPage } from './projects-area/deliverables/DeliverableHistory'
import { DeliverablePage } from './projects-area/deliverables/DeliverablePage'
import { DeliverablesPage } from './projects-area/deliverables/DeliverablesPage'
import { DeliverableTrashPage } from './projects-area/deliverables/DeliverableTrash'
import { deliverablesPageOf } from './projects-area/deliverables/navigation'
import { workflowsPageOf } from './projects-area/workflows/navigation'
import { WorkflowsPage } from './projects-area/workflows/WorkflowsPage'
import { ProjectsPage } from './projects-area/ProjectsPage'
import { RESOURCE_MONITOR_PAGE } from './resource-monitor/contract'
import { ResourceMonitorPage } from './resource-monitor/ResourceMonitorPage'
import { SHARED_TASKS_PAGE } from './shared-tasks/contract'
import { TasksHub } from './tasks-hub/TasksHub'

import type { ScopeRenderContext } from '../app/scopeContent/context'
import type { ReactNode } from 'react'

/** Mexerica's own full pages of a team: the Catalog and the Projects area among them. */
export function renderMexericaTeamPage(ctx: ScopeRenderContext): ReactNode | undefined {
  const { scope, active, currentUserId } = ctx

  if (scope.kind !== 'team') return undefined
  if (active === CAPY_CAPTAIN_PAGE)
    return <CapyCaptainPage key={`${scope.teamId}:${currentUserId}`} teamId={scope.teamId} />
  if (active === RESOURCE_MONITOR_PAGE)
    return (
      <ResourceMonitorPage
        key={`${scope.teamId}:${currentUserId}`}
        team={scope.teamId}
        user={currentUserId}
      />
    )
  if (active === PERSONAL_TASKS_PAGE)
    return (
      <AreaGate userId={currentUserId} area="tasks" name={t('My tasks')}>
        <TasksHub
          key={`${scope.teamId}:${currentUserId}`}
          teamId={scope.teamId}
          userId={currentUserId}
          active={active}
          taskId={ctx.filter || undefined}
          onSelect={(key) => ctx.onSelectActive(key)}
        />
      </AreaGate>
    )
  if (active === SHARED_TASKS_PAGE)
    return (
      <TasksHub
        key={`${scope.teamId}:${currentUserId}`}
        teamId={scope.teamId}
        userId={currentUserId}
        active={active}
        onSelect={(key) => ctx.onSelectActive(key)}
      />
    )
  if (active === PERSONAL_PEOPLE_PAGE)
    return (
      <AreaGate userId={currentUserId} area="people" name={t('People')}>
        <PersonalPeoplePage scope={peopleScope(scope.teamId, currentUserId)} />
      </AreaGate>
    )
  if (active === PERSONAL_NOTES_PAGE)
    return (
      <AreaGate userId={currentUserId} area="notes" name={t('Notes')}>
        <PersonalNotesPage
          scope={notesScope(scope.teamId, currentUserId)}
          onOpenTask={(id) => ctx.onSelectActive(PERSONAL_TASKS_PAGE, id)}
        />
      </AreaGate>
    )
  if (active === MAIL_PAGE)
    return (
      <MailPage
        key={`${scope.teamId}:${currentUserId}`}
        teamId={scope.teamId}
        userId={currentUserId}
      />
    )
  const catalogTab = catalogTabOf(active)

  if (catalogTab)
    return (
      <CatalogHub
        key={`${scope.teamId}:${currentUserId}`}
        teamId={scope.teamId}
        userId={currentUserId}
        active={catalogTab}
        connectors={<ConnectorsPage />}
        onSelect={(key) => ctx.onSelectActive(key)}
        onSelectPage={ctx.onSelectActive}
        onOpenConversation={ctx.onOpenConversation}
        onManageSkills={() => ctx.onOpenSettingsSection('workspace.skills')}
      />
    )
  const projectPage = active === 'team.projects' ? projectPageOf(ctx.filter) : null

  if (active === 'team.projects' && isProjectListPage(ctx.filter))
    return <ProjectManagement key={scope.teamId} teamId={scope.teamId} />
  if (projectPage)
    return (
      <ProjectPage
        key={`${scope.teamId}:${projectPage.projectId ?? 'new'}`}
        teamId={scope.teamId}
        projectId={projectPage.projectId}
        onNavigate={ctx.onFilterChange}
      />
    )
  const deliverablesPage = active === 'team.projects' ? deliverablesPageOf(ctx.filter) : null

  if (deliverablesPage?.view === 'trash')
    return (
      <DeliverableTrashPage
        key={`${scope.teamId}:${deliverablesPage.projectId}:trash`}
        teamId={scope.teamId}
        projectId={deliverablesPage.projectId}
      />
    )
  if (deliverablesPage?.deliverableId && deliverablesPage.view === 'history')
    return (
      <DeliverableHistoryPage
        key={`${scope.teamId}:${deliverablesPage.projectId}:${deliverablesPage.deliverableId}:history`}
        teamId={scope.teamId}
        projectId={deliverablesPage.projectId}
        deliverableId={deliverablesPage.deliverableId}
        onOpenConversation={ctx.onOpenConversation}
      />
    )
  if (deliverablesPage?.deliverableId && deliverablesPage.view === 'corrections')
    return (
      <CorrectionsPage
        key={`${scope.teamId}:${deliverablesPage.projectId}:${deliverablesPage.deliverableId}:corrections`}
        teamId={scope.teamId}
        projectId={deliverablesPage.projectId}
        deliverableId={deliverablesPage.deliverableId}
      />
    )
  if (deliverablesPage?.deliverableId)
    return (
      <DeliverablePage
        key={`${scope.teamId}:${deliverablesPage.projectId}:${deliverablesPage.deliverableId}`}
        teamId={scope.teamId}
        projectId={deliverablesPage.projectId}
        deliverableId={deliverablesPage.deliverableId}
        onOpenConversation={ctx.onOpenConversation}
      />
    )
  if (deliverablesPage)
    return (
      <DeliverablesPage
        key={`${scope.teamId}:${deliverablesPage.projectId}`}
        teamId={scope.teamId}
        projectId={deliverablesPage.projectId}
      />
    )
  const workflowsPage = active === 'team.projects' ? workflowsPageOf(ctx.filter) : null

  if (workflowsPage)
    return (
      <WorkflowsPage
        key={`${scope.teamId}:${workflowsPage.projectId}`}
        teamId={scope.teamId}
        projectId={workflowsPage.projectId}
      />
    )
  if (active === 'team.projects')
    return (
      <ProjectsPage
        key={`${scope.teamId}:${currentUserId}`}
        teamId={scope.teamId}
        filter={ctx.filter}
        onFilterChange={ctx.onFilterChange}
        onOpenConversation={ctx.onOpenConversation}
        onOpenAgentChat={ctx.onOpenAgentChat}
        chatHost={{
          isTeamAdmin: ctx.isTeamAdmin,
          onOpenNuphosLink: ctx.onOpenNuphosLink,
          onOpenSettingsSection: ctx.onOpenSettingsSection,
        }}
      />
    )

  return undefined
}
