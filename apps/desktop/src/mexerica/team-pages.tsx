// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { PluginsPage } from './plugins/PluginsPage'
import { taskScope } from './personal-tasks/client'
import { PERSONAL_TASKS_PAGE } from './personal-tasks/contract'
import { PersonalTasksPage } from './personal-tasks/PersonalTasksPage'
import { ProjectsPage } from './projects-area/ProjectsPage'
import { SHARED_TASKS_PAGE } from './shared-tasks/contract'
import { SharedTasksPage } from './shared-tasks/SharedTasksPage'

import type { ScopeRenderContext } from '../app/scopeContent/context'
import type { ReactNode } from 'react'

/** Mexerica's own full pages of a team: Plugins and the Projects area. */
export function renderMexericaTeamPage(ctx: ScopeRenderContext): ReactNode | undefined {
  const { scope, active, currentUserId } = ctx

  if (scope.kind !== 'team') return undefined
  if (active === SHARED_TASKS_PAGE) return <SharedTasksPage teamId={scope.teamId} />
  if (active === PERSONAL_TASKS_PAGE) {
    const owner = taskScope(scope.teamId, currentUserId)

    return <PersonalTasksPage key={JSON.stringify(owner)} scope={owner} />
  }
  if (active === 'team.plugins')
    return <PluginsPage key={`${scope.teamId}:${currentUserId}`} teamId={scope.teamId} />
  if (active === 'team.projects')
    return (
      <ProjectsPage
        key={`${scope.teamId}:${currentUserId}`}
        teamId={scope.teamId}
        filter={ctx.filter}
        onFilterChange={ctx.onFilterChange}
        onOpenConversation={ctx.onOpenConversation}
        onOpenAgentChat={ctx.onOpenAgentChat}
      />
    )

  return undefined
}
