/* eslint-disable max-lines -- Nine read tools share explicit mappers and fixed query calls. */
// The nine Linear read tools: fixed queries over the account chosen by the runtime, compact
// maps with explicit fields only and a cursor when another page exists.
import { AppError } from '@/lib/errors'

import {
  ACCOUNTS_QUERY,
  GET_ISSUE_QUERY,
  GET_PROJECT_QUERY,
  LIST_COMMENTS_QUERY,
  LIST_CYCLES_QUERY,
  LIST_PROJECTS_QUERY,
  MY_ISSUES_QUERY,
  SEARCH_ISSUES_TEXT_QUERY,
  TEAM_CONTEXT_QUERY,
  TEAM_CYCLES_QUERY,
  searchIssuesQuery,
} from './queries'
import { accountsFor, issueReferenceId, queryLinear } from './tool-runtime'
import { LINEAR_VERBS } from './types'

import type { LinearAccessAccount } from './access'
import type { LinearToolDeps } from './tool-runtime'
import type { LinearVerb } from './types'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

type RawIssue = {
  id: string
  identifier: string
  title: string
  url?: string
  priority?: number
  priorityLabel?: string
  updatedAt?: string
  state?: { id?: string; name?: string; type?: string } | null
  assignee?: { id?: string; name?: string } | null
  team?: { id?: string; name?: string; key?: string } | null
  project?: { id?: string; name?: string } | null
  labels?: { nodes?: { id?: string; name?: string }[] } | null
}

type PageInfo = { hasNextPage?: boolean; endCursor?: string | null }
type Connection<T> = { nodes?: T[] | null; pageInfo?: PageInfo | null }

const page = <T>(connection: Connection<T> | null | undefined, map: (row: T) => unknown) => ({
  items: (connection?.nodes ?? []).map(map),
  nextCursor: connection?.pageInfo?.hasNextPage ? (connection?.pageInfo?.endCursor ?? null) : null,
})

const issueOut = (issue: RawIssue) => ({
  id: issue.id,
  identifier: issue.identifier,
  title: issue.title,
  url: issue.url ?? null,
  state: issue.state
    ? { id: issue.state.id, name: issue.state.name, type: issue.state.type }
    : null,
  assignee: issue.assignee ? { id: issue.assignee.id, name: issue.assignee.name } : null,
  team: issue.team ? { id: issue.team.id, name: issue.team.name, key: issue.team.key } : null,
  project: issue.project ? { id: issue.project.id, name: issue.project.name } : null,
  labels: (issue.labels?.nodes ?? []).map((label) => ({ id: label.id, name: label.name })),
  priority: issue.priority ?? null,
  priorityLabel: issue.priorityLabel ?? null,
  updatedAt: issue.updatedAt ?? null,
})

type AccountInfo = {
  id: string
  source: LinearAccessAccount['source']
  name: string
  linearUser: string | null
  viewer: { id: string; name: string | null } | null
  organization: { id: string; name: string; urlKey: string | null } | null
  teams: { id: string; name: string; key: string }[]
  verbs: LinearVerb[]
}

export async function accountsForTool(
  ctx: PreviewToolContext,
  deps: LinearToolDeps,
): Promise<AccountInfo[]> {
  const byId = new Map<string, { account: LinearAccessAccount; verbs: Set<LinearVerb> }>()

  for (const verb of LINEAR_VERBS) {
    for (const account of await accountsFor(ctx, verb, deps)) {
      const entry = byId.get(account.id) ?? { account, verbs: new Set<LinearVerb>() }

      entry.verbs.add(verb)
      byId.set(account.id, entry)
    }
  }
  const accounts = [...byId.values()]

  return Promise.all(
    accounts.map(async ({ account: row, verbs }) => {
      const data = await queryLinear<{
        viewer?: { id: string; name: string | null } | null
        organization?: { id: string; name: string; urlKey: string | null } | null
        teams?: { nodes?: { id: string; name: string; key: string }[] } | null
      }>(row, ACCOUNTS_QUERY, {}, deps)

      return {
        id: row.id,
        source: row.source,
        name: row.name,
        linearUser: row.linearUser,
        viewer: data.viewer?.id ? { id: data.viewer.id, name: data.viewer.name ?? null } : null,
        organization: data.organization?.id
          ? {
              id: data.organization.id,
              name: data.organization.name,
              urlKey: data.organization.urlKey ?? null,
            }
          : null,
        teams: (data.teams?.nodes ?? []).map((team) => ({
          id: team.id,
          name: team.name,
          key: team.key,
        })),
        verbs: LINEAR_VERBS.filter((verb) => verbs.has(verb)),
      }
    }),
  )
}

/** Public account rows, built field by field; the internal handle and token never leave here. */
export function publicAccounts(info: AccountInfo[]): Record<string, unknown>[] {
  return info.map((entry) => ({
    id: entry.id,
    source: entry.source,
    name: entry.name,
    linearUser: entry.linearUser,
    organization: entry.organization,
    viewer: entry.viewer,
    teams: entry.teams,
    verbs: entry.verbs,
  }))
}

export async function searchIssuesTool(
  account: LinearAccessAccount,
  args: {
    text?: string
    team?: string
    project?: string
    cycle?: string
    assignee?: string
    stateType?: string
    label?: string
    priority?: number
    updatedSince?: string
    orderBy?: 'updated_desc' | 'updated_asc' | 'created_desc' | 'created_asc' | 'priority'
    first?: number
    after?: string
  },
  deps: LinearToolDeps,
) {
  const first = args.first ?? 20
  const filter: Record<string, unknown> = {}

  if (args.team)
    filter.team = /^[A-Z][A-Z0-9]*$/u.test(args.team)
      ? { key: { eq: args.team } }
      : { id: { eq: args.team } }
  if (args.project) filter.project = { id: { eq: args.project } }
  if (args.cycle) filter.cycle = { id: { eq: args.cycle } }
  if (args.assignee) filter.assignee = { id: { eq: args.assignee } }
  if (args.stateType) filter.state = { type: { eq: args.stateType } }
  if (args.label)
    filter.labels = /^[a-f0-9]{8}-/iu.test(args.label)
      ? { id: { eq: args.label } }
      : { name: { containsIgnoreCase: args.label } }
  if (args.priority !== undefined) filter.priority = { eq: args.priority }
  if (args.updatedSince) filter.updatedAt = { gt: args.updatedSince }
  const textOnly = Boolean(args.text) && Object.keys(filter).length === 0 && !args.orderBy

  if (textOnly)
    return queryLinear<{ searchIssues?: Connection<RawIssue> }>(
      account,
      SEARCH_ISSUES_TEXT_QUERY,
      { term: args.text, first, after: args.after ?? null },
      deps,
    ).then((data) => ({ searchIssues: page(data.searchIssues, issueOut) }))
  if (args.text) filter.title = { containsIgnoreCase: args.text }
  const data = await queryLinear<{ issues?: Connection<RawIssue> }>(
    account,
    searchIssuesQuery(args.orderBy),
    { filter, first, after: args.after ?? null },
    deps,
  )

  return { issues: page(data.issues, issueOut) }
}

export async function getIssueTool(
  account: LinearAccessAccount,
  args: { issue: string },
  deps: LinearToolDeps,
) {
  const data = await queryLinear<{ issue?: Record<string, unknown> | null }>(
    account,
    GET_ISSUE_QUERY,
    { id: issueReferenceId(args.issue) },
    deps,
  )

  if (!data.issue) throw new AppError(404, 'linear_not_found', 'Linear issue not found')
  const issue = data.issue as {
    id: string
    identifier: string
    title: string
    description?: string | null
    url?: string
    state?: { id: string; name: string; type: string } | null
    assignee?: { id: string; name: string | null } | null
    team?: { id: string; name: string; key: string } | null
    labels?: { nodes?: { id: string; name: string; color?: string | null }[] }
    cycle?: { id: string; name: string; number?: number; startsAt?: string; endsAt?: string } | null
    project?: { id: string; name: string; state?: string; progress?: number } | null
    parent?: {
      id: string
      identifier: string
      title: string
      state?: { name?: string; type?: string }
    } | null
    children?: {
      nodes?: {
        id: string
        identifier: string
        title: string
        state?: { name?: string; type?: string }
      }[]
    }
    relations?: {
      nodes?: {
        id: string
        type: string
        relatedIssue?: {
          id: string
          identifier: string
          title: string
          state?: { name?: string; type?: string }
        }
      }[]
    }
    attachments?: { nodes?: { id: string; title?: string; url?: string }[] }
    priority?: number
    priorityLabel?: string
    estimate?: number | null
    dueDate?: string | null
    createdAt?: string
    updatedAt?: string
  }

  return {
    issue: {
      ...issueOut(issue as unknown as RawIssue),
      description: issue.description ?? '',
      cycle: issue.cycle
        ? {
            id: issue.cycle.id,
            name: issue.cycle.name,
            number: issue.cycle.number ?? null,
            startsAt: issue.cycle.startsAt ?? null,
            endsAt: issue.cycle.endsAt ?? null,
          }
        : null,
      parent: issue.parent
        ? {
            id: issue.parent.id,
            identifier: issue.parent.identifier,
            title: issue.parent.title,
            state: issue.parent.state?.name ?? null,
          }
        : null,
      children: (issue.children?.nodes ?? []).map((child) => ({
        id: child.id,
        identifier: child.identifier,
        title: child.title,
        state: child.state?.name ?? null,
      })),
      relations: (issue.relations?.nodes ?? []).map((relation) => ({
        id: relation.id,
        type: relation.type,
        relatedIssue: relation.relatedIssue
          ? {
              id: relation.relatedIssue.id,
              identifier: relation.relatedIssue.identifier,
              title: relation.relatedIssue.title,
              state: relation.relatedIssue.state?.name ?? null,
            }
          : null,
      })),
      attachments: (issue.attachments?.nodes ?? []).map((attachment) => ({
        id: attachment.id,
        title: attachment.title ?? null,
        url: attachment.url ?? null,
      })),
      estimate: issue.estimate ?? null,
      dueDate: issue.dueDate ?? null,
      createdAt: issue.createdAt ?? null,
    },
  }
}

export async function listCommentsTool(
  account: LinearAccessAccount,
  args: { issue: string; first?: number; after?: string },
  deps: LinearToolDeps,
) {
  const data = await queryLinear<{
    issue?: {
      id: string
      identifier: string
      comments?: Connection<{
        id: string
        body: string
        createdAt?: string
        updatedAt?: string
        user?: { id: string; name: string | null } | null
      }>
    } | null
  }>(
    account,
    LIST_COMMENTS_QUERY,
    { id: issueReferenceId(args.issue), first: args.first ?? 20, after: args.after ?? null },
    deps,
  )

  if (!data.issue) throw new AppError(404, 'linear_not_found', 'Linear issue not found')

  return {
    issue: { id: data.issue.id, identifier: data.issue.identifier },
    comments: page(data.issue.comments, (comment) => ({
      id: comment.id,
      body: comment.body,
      author: comment.user ? { id: comment.user.id, name: comment.user.name ?? null } : null,
      createdAt: comment.createdAt ?? null,
      updatedAt: comment.updatedAt ?? null,
    })),
  }
}

export async function myIssuesTool(
  account: LinearAccessAccount,
  args: { first?: number; after?: string },
  deps: LinearToolDeps,
) {
  const data = await queryLinear<{
    viewer?: { id: string; name: string | null; assignedIssues?: Connection<RawIssue> } | null
  }>(account, MY_ISSUES_QUERY, { first: args.first ?? 20, after: args.after ?? null }, deps)

  return {
    viewer: data.viewer ? { id: data.viewer.id, name: data.viewer.name ?? null } : null,
    issues: page(data.viewer?.assignedIssues, issueOut),
  }
}

export async function teamContextTool(
  account: LinearAccessAccount,
  args: { team: string },
  deps: LinearToolDeps,
) {
  const data = await queryLinear<{
    team?: {
      id: string
      name: string
      key: string
      states?: { nodes?: { id: string; name: string; type: string; position?: number }[] }
      labels?: { nodes?: { id: string; name: string; color?: string | null }[] }
      members?: { nodes?: { id: string; name: string | null }[] }
    } | null
  }>(account, TEAM_CONTEXT_QUERY, { id: args.team }, deps)

  if (!data.team) throw new AppError(404, 'linear_not_found', 'Linear team not found')
  const team = data.team

  return {
    team: {
      id: team.id,
      name: team.name,
      key: team.key,
      states: (team.states?.nodes ?? []).map((state) => ({
        id: state.id,
        name: state.name,
        type: state.type,
      })),
      labels: (team.labels?.nodes ?? []).map((label) => ({
        id: label.id,
        name: label.name,
        color: label.color ?? null,
      })),
      members: (team.members?.nodes ?? []).map((member) => ({
        id: member.id,
        name: member.name ?? null,
      })),
    },
  }
}

const projectOut = (project: {
  id: string
  name: string
  description?: string | null
  state?: string | null
  progress?: number | null
  startDate?: string | null
  targetDate?: string | null
  url?: string | null
  health?: string | null
  updatedAt?: string | null
  projectMilestones?: {
    nodes?: { id: string; name: string; targetDate?: string | null; progress?: number | null }[]
  }
}) => ({
  id: project.id,
  name: project.name,
  description: project.description ?? '',
  state: project.state ?? null,
  progress: project.progress ?? null,
  startDate: project.startDate ?? null,
  targetDate: project.targetDate ?? null,
  url: project.url ?? null,
  health: project.health ?? null,
  updatedAt: project.updatedAt ?? null,
  milestones: (project.projectMilestones?.nodes ?? []).map((milestone) => ({
    id: milestone.id,
    name: milestone.name,
    targetDate: milestone.targetDate ?? null,
    progress: milestone.progress ?? null,
  })),
})

export async function listProjectsTool(
  account: LinearAccessAccount,
  args: { first?: number; after?: string },
  deps: LinearToolDeps,
) {
  const data = await queryLinear<{ projects?: Connection<Parameters<typeof projectOut>[0]> }>(
    account,
    LIST_PROJECTS_QUERY,
    { first: args.first ?? 20, after: args.after ?? null },
    deps,
  )

  return { projects: page(data.projects, projectOut) }
}

export async function getProjectTool(
  account: LinearAccessAccount,
  args: { project: string },
  deps: LinearToolDeps,
) {
  const data = await queryLinear<{
    project?:
      | (Parameters<typeof projectOut>[0] & {
          lead?: { id: string; name: string | null } | null
          updates?: {
            nodes?: {
              id: string
              body: string
              health?: string | null
              createdAt?: string
              url?: string | null
              user?: { id: string; name: string | null } | null
            }[]
          }
        })
      | null
  }>(account, GET_PROJECT_QUERY, { id: args.project }, deps)

  if (!data.project) throw new AppError(404, 'linear_not_found', 'Linear project not found')
  const project = data.project

  return {
    project: {
      ...projectOut(project),
      lead: project.lead ? { id: project.lead.id, name: project.lead.name ?? null } : null,
      updates: (project.updates?.nodes ?? []).map((update) => ({
        id: update.id,
        body: update.body,
        health: update.health ?? null,
        createdAt: update.createdAt ?? null,
        url: update.url ?? null,
        author: update.user ? { id: update.user.id, name: update.user.name ?? null } : null,
      })),
    },
  }
}

const cycleOut = (cycle: {
  id: string
  name: string
  number?: number
  startsAt?: string
  endsAt?: string
  completedAt?: string | null
  progress?: number | null
}) => ({
  id: cycle.id,
  name: cycle.name,
  number: cycle.number ?? null,
  startsAt: cycle.startsAt ?? null,
  endsAt: cycle.endsAt ?? null,
  completedAt: cycle.completedAt ?? null,
  progress: cycle.progress ?? null,
})

export async function listCyclesTool(
  account: LinearAccessAccount,
  args: { team?: string; first?: number; after?: string },
  deps: LinearToolDeps,
) {
  const first = args.first ?? 20

  if (args.team) {
    const data = await queryLinear<{
      team?: {
        id: string
        name: string
        key: string
        activeCycle?: Parameters<typeof cycleOut>[0] | null
        cycles?: Connection<Parameters<typeof cycleOut>[0]>
      } | null
    }>(account, TEAM_CYCLES_QUERY, { id: args.team, first, after: args.after ?? null }, deps)

    if (!data.team) throw new AppError(404, 'linear_not_found', 'Linear team not found')

    return {
      team: { id: data.team.id, name: data.team.name, key: data.team.key },
      activeCycle: data.team.activeCycle ? cycleOut(data.team.activeCycle) : null,
      cycles: page(data.team.cycles, cycleOut),
    }
  }
  const data = await queryLinear<{ cycles?: Connection<Parameters<typeof cycleOut>[0]> }>(
    account,
    LIST_CYCLES_QUERY,
    { first, after: args.after ?? null },
    deps,
  )

  return { activeCycle: null, cycles: page(data.cycles, cycleOut) }
}
