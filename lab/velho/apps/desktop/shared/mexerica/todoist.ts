/**
 * The person's own Todoist (MEP-1975), as the server lists it under `/teams/:teamId/todoist`: one
 * account for their Bots and, apart from it, one for the sync with My tasks. Todoist's tokens stay
 * on the server; the app never sees them.
 */
import { text } from './json-shape.ts'
import { officialMcpMissing } from './official-mcp.ts'

export { newInitiator } from './official-mcp.ts'

export const TODOIST_PURPOSES = ['bots', 'sync'] as const

export type TodoistPurpose = (typeof TODOIST_PURPOSES)[number]

export const TODOIST_EFFECTS = ['read', 'create', 'edit', 'delete'] as const

export type TodoistEffect = (typeof TODOIST_EFFECTS)[number]

export type TodoistAccount = {
  email: string
  name: string
  status: 'active' | 'reconnect'
  /** The person chose read-only access in Todoist: nothing can be written. */
  readOnly: boolean
  accountKey?: string
  accessRevision?: string
  canDelete?: boolean
  bots: { botId: string; effects: TodoistEffect[] }[]
  /** Whether Bots made later get in; absent on a server that does not keep it. */
  newBots?: boolean
  allProjects: boolean
  projectIds: string[]
}

export type TodoistProject = {
  parentId?: string
  id: string
  name: string
  shared: boolean
  inbox: boolean
}
export type TodoistDraftAccess = {
  channelId: string
  botId: string
  projectId: string
  revision: string
  effects: TodoistEffect[]
}

export type TodoistProjectChoice = { allProjects: boolean; projectIds: string[] }

export const TODOIST_FIELDS = ['title', 'notes', 'priority', 'due'] as const

export type TodoistField = (typeof TODOIST_FIELDS)[number]
export type TodoistSide = 'mexerica' | 'todoist'

export const TODOIST_HELD = [
  'repeats',
  'subtask',
  'appointment',
  'too_long',
  'date',
  'refused',
] as const
export type TodoistHeld = {
  side: TodoistSide
  title: string
  /** `other`: a reason from a newer server. */
  reason: (typeof TODOIST_HELD)[number] | 'other'
}

export type TodoistConflict = {
  pairId: string
  title: string
  field: TodoistField
  /** The two versions as text: a priority's name, or a date or instant for `due`. */
  mexerica: string
  todoist: string
  token: string
}

export const TODOIST_PROBLEMS = [
  'reconnect',
  'project_missing',
  'project_shared',
  'list_missing',
  'tasks_off',
  'full',
  'failed',
] as const

export type TodoistProblem = (typeof TODOIST_PROBLEMS)[number]

export type TodoistLink = {
  project: { id: string; name: string }
  listId: string
  state: 'active' | 'paused'
  problem: TodoistProblem | null
  running: boolean
  linked: number
  held: TodoistHeld[]
  /** Pairs that ended because one side was deleted or moved away; the other side was kept. */
  ended: number
  conflicts: TodoistConflict[]
  syncedAt: string | null
}

export type TodoistState = {
  available: boolean
  /** The server takes which Bots use a new account with the sign-in. */
  botAccess?: true
  openTasks?: true
  draftAccess?: true
  bots: TodoistAccount | null
  sync: {
    /** My tasks is on for this person here. */
    available: boolean
    account: TodoistAccount | null
    /** Their lists in My tasks, besides the inbox. */
    lists: { id: string; name: string }[]
    link: TodoistLink | null
  }
}

export type TodoistSyncChoice = { projectId: string; listId: string }
export type TodoistResolve = Pick<TodoistConflict, 'pairId' | 'field' | 'token'> & {
  keep: TodoistSide
}

export type TodoistCopies = { count: number; titles: string[] }
export type TodoistPreview = {
  project: { id: string; name: string }
  listId: string
  toMexerica: TodoistCopies
  toTodoist: TodoistCopies
  joined: number
  differing: number
  held: TodoistHeld[]
  fits: boolean
  token: string
}

/** What came back from Todoist's page in the browser. */
export type TodoistReturn =
  | { teamId: string; purpose: TodoistPurpose }
  | { teamId?: string; error: string; sourcePurpose?: TodoistPurpose }

/** Todoist's own consent page; nothing else is opened in the browser. */
export function isTodoistAuthorizeUrl(value: unknown): value is string {
  const url = text(value) ? URL.parse(value) : null

  return (
    url?.protocol === 'https:' &&
    ['app.todoist.com', 'todoist.com'].includes(url.hostname) &&
    url.port === '' &&
    url.username === '' &&
    url.password === ''
  )
}

/** A server from before Todoist answers these routes with "not found". */
export const todoistMissing = officialMcpMissing

const ERRORS = {
  access_denied: 'canceled',
  todoist_not_found: 'expired',
  todoist_not_ready: 'expired',
  todoist_read_only: 'read_only',
  todoist_bot_invalid: 'changed',
  todoist_other_account: 'other_account',
  todoist_reconnect: 'reconnect',
  todoist_not_connected: 'reconnect',
  todoist_preview_changed: 'changed',
  todoist_conflict_changed: 'changed',
  todoist_sync_exists: 'changed',
  todoist_sync_not_found: 'changed',
  todoist_sync_running: 'running',
  todoist_project_missing: 'choose_other',
  todoist_project_shared: 'shared',
  todoist_preview_needed: 'changed',
  todoist_list_missing: 'choose_other',
  todoist_too_many: 'full',
  todoist_unavailable: 'unavailable',
  connection_policy_changed: 'bots_changed',
} as const

export type TodoistError = (typeof ERRORS)[keyof typeof ERRORS] | 'failed'

export const todoistError = (code: string | undefined): TodoistError =>
  code && Object.hasOwn(ERRORS, code) ? ERRORS[code as keyof typeof ERRORS] : 'failed'
