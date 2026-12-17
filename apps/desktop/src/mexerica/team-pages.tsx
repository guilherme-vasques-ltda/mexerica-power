// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { notesScope } from './personal-notes/client'
import { PERSONAL_NOTES_PAGE } from './personal-notes/contract'
import { PersonalNotesPage } from './personal-notes/PersonalNotesPage'
import { peopleScope } from './personal-people/client'
import { PERSONAL_PEOPLE_PAGE } from './personal-people/contract'
import { PersonalPeoplePage } from './personal-people/PersonalPeoplePage'
import { PluginsPage } from './plugins/PluginsPage'
import { ProjectsPage } from './projects-area/ProjectsPage'
import { SHARED_TASKS_PAGE } from './shared-tasks/contract'
import { SharedTasksPage } from './shared-tasks/SharedTasksPage'

import type { ScopeRenderContext } from '../app/scopeContent/context'
import type { ReactNode } from 'react'

/** Mexerica's own full pages of a team: Plugins and the Projects area. */
export function renderMexericaTeamPage(ctx: ScopeRenderContext): ReactNode | undefined {
  const { scope, active, currentUserId } = ctx

  if (scope.kind !== 'team') return undefined
  if (active === PERSONAL_PEOPLE_PAGE)
    return <PersonalPeoplePage scope={peopleScope(scope.teamId, currentUserId)} />
  if (active === PERSONAL_NOTES_PAGE)
    return <PersonalNotesPage scope={notesScope(scope.teamId, currentUserId)} />
  if (active === SHARED_TASKS_PAGE) return <SharedTasksPage teamId={scope.teamId} />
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
