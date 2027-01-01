// What the preview answers in place of the server, keeping changes in memory.
import type { Issue, LinkState } from '../../shared/mexerica/project-issues/model'
import type { IssuesOperation } from '../../shared/mexerica/project-issues/request'

import {
  ISSUES,
  MARKETING_ISSUES,
  PEOPLE,
  PROJECTS,
  SHOP,
  MARKETING,
  TASKS,
  TEAMS,
} from './issues-data'
import { descriptions, pageAnswer } from './issues-page-server'

let issues = [...ISSUES]
let tasks = [...TASKS]
let linked: boolean | null = null
let consent: 'yes' | 'no' | 'unset' | null = null
let create: 'yes' | 'no' | null = null
let sync = { enabled: true, createIssue: true }
let kind: 'team' | 'project' | 'all' = 'team'
let next = 61

/** Forgets what a person answered, so one test does not start with another's yes. */
export function forgetAnswers() {
  consent = null
  create = null
}

const ok = (value: unknown) => ({ ok: true, value })
const failure = (status: number, code: string, message: string) => ({
  ok: false,
  status,
  code,
  message: `__ATLAS_API_ERROR__${JSON.stringify({ message, code })}`,
})

function linkState(screen: string): LinkState {
  if (!(linked ?? !['unlinked', 'unlinkedmember', 'link'].includes(screen)))
    return { linked: false, access: 'none', canEdit: screen !== 'unlinkedmember' }
  if (screen === 'noaccount') return { linked: true, access: 'none', canEdit: false }
  if (screen === 'noaccess')
    return { linked: true, access: 'none', canEdit: false, connected: true }
  if (screen === 'reconnect') return { linked: true, access: 'reconnect', canEdit: true }
  if (screen === 'unavailable') return { linked: true, access: 'unavailable', canEdit: true }

  return {
    linked: true,
    access: 'ok',
    canEdit: true,
    canWrite: !['readonly', 'issuereadonly', 'viewer'].includes(screen),
    ...(screen === 'viewer' && { readOnly: 'role' as const }),
    consent: consent ?? (screen === 'consent' ? 'unset' : 'yes'),
    create: create ?? (['consent', 'askcreate'].includes(screen) ? 'unset' : 'yes'),
    askCreate: screen === 'askcreate' && create === null,
    link: {
      kind,
      id: kind === 'all' ? null : kind === 'team' ? SHOP.id : PROJECTS.reab.id,
      name: kind === 'team' ? SHOP.name : kind === 'project' ? PROJECTS.reab.name : 'Aurora',
      organization: 'Aurora',
      revision: 1,
      generation: '90000000-0000-4000-8000-000000000001',
      sync: screen === 'off' ? { enabled: false, createIssue: false } : sync,
    },
  }
}

function listed(screen: string, filter: Record<string, unknown> = {}) {
  const inLink =
    kind === 'all' || screen === 'consent'
      ? [...issues, ...MARKETING_ISSUES]
      : kind === 'project'
        ? issues.filter((issue) => issue.project?.id === PROJECTS.reab.id)
        : issues
  const has = (name: string, value: string) =>
    !filter[name] || (filter[name] as unknown[]).map(String).includes(value)

  return inLink.filter(
    (issue) =>
      has('stateType', issue.state.type) &&
      has('state', issue.state.id) &&
      has('priority', String(issue.priority)) &&
      has('assignee', issue.assignee?.id ?? 'none') &&
      has('cycle', issue.cycle?.id ?? 'none') &&
      has('project', issue.project?.id ?? 'none') &&
      (!filter.label ||
        issue.labels.some((label) => (filter.label as string[]).includes(label.id))) &&
      (!filter.q ||
        `${issue.identifier} ${issue.title}`
          .toLowerCase()
          .includes((filter.q as string).toLowerCase())),
  )
}

function applied(issue: Issue, changes: Record<string, unknown>): Issue {
  const team = TEAMS.find((each) => each.id === issue.team.id)!

  return {
    ...issue,
    ...(changes.title !== undefined && { title: changes.title as string }),
    ...(changes.dueDate !== undefined && { dueDate: changes.dueDate as string | null }),
    ...(changes.parentId !== undefined && { parentId: changes.parentId as string | null }),
    ...(changes.subIssueSortOrder !== undefined && {
      subIssueSortOrder: changes.subIssueSortOrder as number,
    }),
    ...(changes.priority !== undefined && { priority: changes.priority as number }),
    ...(changes.stateId !== undefined && {
      state: team.states.find((state) => state.id === changes.stateId)!,
    }),
    ...(changes.assigneeId !== undefined && {
      assignee: team.members.find((person) => person.id === changes.assigneeId) ?? null,
    }),
    ...(changes.labelIds !== undefined && {
      labels: team.labels.filter((label) => (changes.labelIds as string[]).includes(label.id)),
    }),
  }
}

const later = <T>(value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), 500))

export async function answer(screen: string, op: IssuesOperation | { kind: 'capabilities' }) {
  switch (op.kind) {
    case 'projectIssue':
    case 'projectIssueComment':
    case 'projectIssueCommentEdit':
    case 'projectIssueReact':
    case 'projectIssueUnreact':
    case 'projectIssueStart':
    case 'projectIssueBots':
    case 'projectIssueSplit':
    case 'projectIssueSplitCancel':
      return pageAnswer(screen, op, issues)
    case 'capabilities':
      return ok({
        projects: 1,
        ...(screen !== 'noserver' && { projectIssues: 1, projectIssueSplit: 1 }),
      })
    case 'projectIssueLink':
      return screen === 'error' ? failure(500, 'internal', 'Internal error') : ok(linkState(screen))
    case 'projectIssueMeta':
      return ok({
        viewer: PEOPLE.ma,
        teams: kind === 'all' ? TEAMS : TEAMS.slice(0, screen === 'consent' ? 2 : 1),
        nextCursor: null,
      })
    case 'projectIssues':
      if (screen === 'loading') return new Promise(() => undefined)

      return ok({
        issues: screen === 'empty' ? [] : listed(screen, op.filter),
        nextCursor: null,
      })
    case 'projectIssueChildren':
      return ok({
        issues: issues
          .filter((i) => i.parentId === op.issueId)
          .sort((a, b) => (a.subIssueSortOrder ?? 1e9) - (b.subIssueSortOrder ?? 1e9)),
        nextCursor: null,
      })
    case 'projectIssueTasks':
      return ok({
        tasks:
          screen === 'fail'
            ? tasks.map((task) =>
                task.sessionId === 't57'
                  ? { ...task, sync: 'failed', errorCode: 'linear_failed' }
                  : task,
              )
            : screen === 'choose'
              ? [
                  ...tasks,
                  {
                    sessionId: 'new',
                    title: 'Cortar as fotos dos vasos novos',
                    own: true,
                    status: 'open',
                    bot: null,
                    pulls: [],
                    issueId: null,
                    sync: 'choose',
                  },
                ]
              : tasks,
      })
    case 'projectIssueUpdate': {
      if (screen === 'refuse')
        return later(
          failure(422, 'linear_refused', 'A equipe não permite pular direto para este estado.'),
        )
      const issue = [...issues, ...MARKETING_ISSUES].find((each) => each.id === op.issueId)!
      const changed = applied(issue, op.changes)

      issues = issues.map((each) => (each.id === changed.id ? changed : each))
      if (op.changes.description !== undefined) descriptions.set(changed.id, op.changes.description)

      return later(ok({ issue: changed }))
    }
    case 'projectIssueCreate': {
      const team = TEAMS.find((each) => each.id === op.draft.teamId) ?? TEAMS[0]!
      const blank: Issue = {
        ...ISSUES[1]!,
        id: op.draft.id,
        identifier: `${team.key}-${next++}`,
        title: op.draft.title,
        labels: [],
        assignee: null,
        priority: 0,
        dueDate: null,
        team,
      }
      const issue = applied(blank, { ...op.draft })

      issues = [issue, ...issues]

      return later(ok({ issue }))
    }
    case 'projectIssueOptions':
      return ok({
        accounts: [
          {
            id: 'key:1',
            source: 'key',
            name: 'Aurora',
            linearUser: 'Marina Prado',
            organization: { name: 'Aurora' },
            status: 'active',
          },
        ],
        teams: op.accountId ? { nodes: [SHOP, MARKETING], nextCursor: null } : null,
        projects: op.accountId ? { nodes: Object.values(PROJECTS), nextCursor: null } : null,
      })
    case 'projectIssueSaveLink':
      linked = true
      kind = op.scope.kind
      consent = 'yes'

      return ok(linkState(screen))
    case 'projectIssueSaveSync':
      sync = op.sync

      return ok(linkState(screen))
    case 'projectIssueUnlink':
      linked = false

      return ok(undefined)
    case 'projectIssueConsent':
      if (op.create === undefined) consent = op.allowed ? 'yes' : 'no'
      if (op.create !== undefined || (op.creating && sync.createIssue))
        create = (op.create ?? true) ? 'yes' : 'no'

      return ok({ consent })
    case 'projectIssueChoose':
      tasks = [...tasks]

      return ok({ task: null })
    case 'projectIssueRetry':
      return later(ok({ task: null }))
  }
}
