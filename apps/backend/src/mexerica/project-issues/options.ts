// What a person can pick when linking: their accounts, and what one of them sees.
import { accountOfRef } from '../linear/account-handle'
import { listAccounts } from '../linear/connections'
import { resolveAccountRef } from '../linear/grants'

import { OPTIONS_QUERY } from './queries'
import { withSession } from './session'
import { nextCursor, teamView } from './shape'

import type { ProjectSeen } from './session'
import type { Page } from './shape'
import type { LinearFetch } from '../linear/api'
import type { Owner } from '../linear/connections'

type Team = { id: string; key: string; name: string; visibility?: string }
type Project = ProjectSeen & { id: string; name: string }

export async function linkOptions(
  owner: Owner,
  input: { accountId?: string; teamsAfter?: string; projectsAfter?: string },
  fetch?: LinearFetch,
) {
  const accounts = (await listAccounts(owner)).map(
    ({ id, source, name, linearUser, organization, status }) => ({
      id,
      source,
      name,
      linearUser,
      organization,
      status,
    }),
  )

  if (!input.accountId) return { accounts, teams: null, projects: null }
  const account = accountOfRef(owner, await resolveAccountRef(owner, input.accountId))

  return withSession(account, null, fetch, async (session) => {
    const data = await session.read<{ teams: Page<Team>; projects: Page<Project> }>(OPTIONS_QUERY, {
      teamsAfter: input.teamsAfter ?? null,
      projectsAfter: input.projectsAfter ?? null,
    })

    return {
      accounts,
      teams: {
        nodes: data.teams.nodes.filter(session.visible).map(teamView),
        nextCursor: nextCursor(data.teams),
      },
      projects: {
        nodes: data.projects.nodes
          .filter(session.visibleProject)
          .map(({ id, name }) => ({ id, name })),
        nextCursor: nextCursor(data.projects),
      },
    }
  })
}
