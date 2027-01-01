// A project's Linear issues as the server answers them, and what the app may ask about them.

export type StateType =
  'triage' | 'backlog' | 'unstarted' | 'started' | 'completed' | 'canceled' | 'duplicate'

export type IssueState = {
  id: string
  name: string
  type: StateType
  color: string
  position: number
}
export type Person = {
  id: string
  name: string
  avatarUrl: string | null
  /** The profile address Linear reads as a mention; only the team's members carry it. */
  url?: string
}
export type Label = { id: string; name: string; color: string }
export type Cycle = {
  id: string
  name: string | null
  number: number
  startsAt: string | null
  endsAt: string | null
}
export type Named = { id: string; name: string }
export type Team = { id: string; key: string; name: string }

export type Issue = {
  id: string
  identifier: string
  title: string
  url: string
  /** 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
  priority: number
  dueDate: string | null
  updatedAt: string
  createdAt?: string
  subIssueSortOrder?: number | null
  state: IssueState
  assignee: Person | null
  labels: Label[]
  cycle: Cycle | null
  project: Named | null
  team: Team
  parentId: string | null
  /** Direct sub-issues only; `done` and `total` are unknown when there are too many to count. */
  subIssues: { done: number | null; total: number | null; more: boolean }
}

export type IssuePage = { issues: Issue[]; nextCursor: string | null }

export type TeamMeta = Team & {
  states: IssueState[]
  labels: Label[]
  members: Person[]
  cycles: Cycle[]
}
export type IssueMeta = { viewer: Person; teams: TeamMeta[]; nextCursor: string | null }

export type ScopeKind = 'team' | 'project' | 'all'
export type IssueScope = { kind: 'team' | 'project'; id: string } | { kind: 'all' }
export type IssueSync = { enabled: boolean; createIssue: boolean }
export type Consent = 'yes' | 'no' | 'unset'

export type LinkState =
  | { linked: false; access: 'none'; canEdit: boolean }
  | {
      linked: true
      access: 'none' | 'reconnect' | 'unavailable'
      canEdit: boolean
      /** With no access: they already connected a Linear of their own. Older servers leave it out. */
      connected?: boolean
    }
  | {
      linked: true
      access: 'ok'
      canEdit: boolean
      canWrite: boolean
      /** Their role in the team only reads; a Linear account of their own changes nothing. */
      readOnly?: 'role'
      consent: Consent
      /** The person's answer about new issues in their name. Older servers leave both out. */
      create?: Consent
      askCreate?: boolean
      link: {
        kind: ScopeKind
        id: string | null
        name: string
        /** Older servers leave it out. */
        organization?: string
        revision: number
        generation: string
        sync: IssueSync
      }
    }

export type LinkAccount = {
  id: string
  source: 'key' | 'oauth' | 'workspace'
  name: string
  linearUser: string | null
  organization: { name: string } | null
  status: 'active' | 'reconnect'
}
export type LinkOptions = {
  accounts: LinkAccount[]
  teams: { nodes: Team[]; nextCursor: string | null } | null
  projects: { nodes: Named[]; nextCursor: string | null } | null
}

export type TaskSync = 'off' | 'ok' | 'pending' | 'failed' | 'choose'
export type IssueTask = {
  sessionId: string
  title: string
  /** Older servers leave it out. */
  own?: boolean
  status: 'open' | 'waiting' | 'ready' | 'blocked' | 'failed' | 'done'
  bot: Named | null
  pulls: { key: string; title: string; url: string; state: string; linkedAt?: string }[]
  /** What the Task reported when it finished. */
  report?: { summary: string; at: string }
  issueId: string | null
  sync: TaskSync
  errorCode?: string
}

export type ListFilter = {
  state?: string[]
  stateType?: StateType[]
  assignee?: string[]
  label?: string[]
  priority?: number[]
  cycle?: string[]
  project?: string[]
  q?: string
}

export type IssueDraft = {
  /** Made by the app and kept across retries, so an attempt never creates two issues. */
  id: string
  teamId?: string
  title: string
  description?: string
  stateId?: string
  assigneeId?: string
  priority?: number
  labelIds?: string[]
  cycleId?: string
  projectId?: string
  parentId?: string
}

export type IssueChanges = {
  title?: string
  description?: string
  dueDate?: string | null
  parentId?: string | null
  subIssueSortOrder?: number
  stateId?: string
  assigneeId?: string | null
  priority?: number
  labelIds?: string[]
  cycleId?: string | null
  projectId?: string | null
}

/** Another issue named by this one: a parent, a sub-issue or a related one. */
export type IssueRef = {
  id: string
  identifier: string
  title: string
  url: string
  state: IssueState
  team: Team
}
export type Reaction = { id: string; emoji: string; user: Named | null }
export type Comment = {
  id: string
  body: string
  url: string
  createdAt: string
  updatedAt: string
  parent: { id: string } | null
  /** Null for what Linear or an integration wrote. */
  user: Person | null
  reactions: Reaction[]
  /** Written by the automatic updates; older servers leave it out. */
  agent?: boolean
}
export type HistoryEntry = {
  id: string
  createdAt: string
  updatedDescription?: boolean | null
  actor: Person | null
  fromState: Omit<IssueState, 'position'> | null
  toState: Omit<IssueState, 'position'> | null
  fromAssignee: Person | null
  toAssignee: Person | null
  fromPriority: number | null
  toPriority: number | null
  fromTitle: string | null
  toTitle: string | null
  fromDueDate: string | null
  toDueDate: string | null
  fromEstimate: number | null
  toEstimate: number | null
  fromCycle: Cycle | null
  toCycle: Cycle | null
  fromProject: Named | null
  toProject: Named | null
  addedLabels: Label[] | null
  removedLabels: Label[] | null
}
export type Paged<T> = { nodes: T[]; nextCursor: string | null }
export type IssueDetail = {
  issue: Issue & { description: string | null; creator?: Person | null }
  agentCreated?: boolean
  ancestors: IssueRef[]
  comments: Paged<Comment>
  history: Paged<HistoryEntry>
}
export type StartedTask = { sessionId: string; existing: boolean }
