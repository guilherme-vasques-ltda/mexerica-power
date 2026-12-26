// What Mexerica reads and writes in Todoist (API v1). Reads are REST; every write is a Sync
// command, whose id makes a repeat of the same command harmless.
import { randomUUID } from 'node:crypto'

import { send, TodoistError } from './http'

import type { TodoistFetch } from './http'

const ID = /^[A-Za-z0-9_-]{1,64}$/u
const PAGE = 200
const MAX_PAGES = 20

/** Todoist lists completed tasks at most three months at a time. */
export const COMPLETED_DAYS = 90

const DAY_MS = 86_400_000

export const isTodoistId = (value: string) => ID.test(value)

export type TodoistDue = {
  date: string
  timezone?: string | null
  string?: string
  is_recurring?: boolean
}

export type TodoistTask = {
  id: string
  project_id: string
  section_id: string | null
  parent_id: string | null
  content: string
  description: string
  priority: number
  due: TodoistDue | null
  deadline?: { date?: string | null } | null
  labels: string[]
  checked: boolean
  is_deleted: boolean
  completed_at: string | null
}

export type TodoistProject = {
  id: string
  name: string
  parent_id?: string | null
  is_shared?: boolean
  /** Who can open it in a Todoist team, invited or not. */
  access?: { visibility?: string } | null
  public_access?: boolean
  /** Team projects only: anyone with the invite link can see it and join. */
  is_link_sharing_enabled?: boolean | null
  /** Filled in private projects too, so it says nothing about who can open one. */
  public_key?: string | null
  is_archived?: boolean
  is_deleted?: boolean
  is_frozen?: boolean
  inbox_project?: boolean
}

/** Whether anyone else can open the project: private only when all three signs are there and say so, and no invite link is on. */
export const openToOthers = (project: TodoistProject) =>
  !(
    project.is_shared === false &&
    project.public_access === false &&
    project.access?.visibility === 'restricted' &&
    !project.is_link_sharing_enabled
  )

export type TodoistSection = { id: string; project_id: string; name: string }

export type TodoistUser = {
  id: string
  email: string
  full_name?: string
  tz_info?: { timezone?: string }
}

type Query = Record<string, string | number | undefined>

export type Api = { token: string; fetch?: TodoistFetch }

function get<T>({ token, fetch }: Api, path: string, query: Query = {}): Promise<T> {
  const search = new URLSearchParams()

  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) search.set(key, String(value))
  }
  const suffix = search.size > 0 ? `?${search.toString()}` : ''

  return send(
    `/api/v1${path}${suffix}`,
    { method: 'GET', headers: { authorization: `Bearer ${token}`, accept: 'application/json' } },
    fetch,
  ) as Promise<T>
}

/** One id inside a path; anything else is answered as not found, before any call. */
function pathId(id: string): string {
  if (!isTodoistId(id)) throw new TodoistError(404, 'not_found')

  return id
}

type Page<T> = { results?: T[]; items?: T[]; next_cursor?: string | null } | null

/** Every page of a list. A list cut short would look like deleted tasks, so it fails instead. */
async function all<T>(api: Api, path: string, query: Query): Promise<T[]> {
  const rows: T[] = []
  let cursor: string | undefined

  for (let page = 0; page < MAX_PAGES; page++) {
    const body = await get<Page<T>>(api, path, { ...query, limit: PAGE, cursor })
    const found = body?.results ?? body?.items

    if (!Array.isArray(found)) throw new TodoistError(502, 'shape')
    rows.push(...found)
    cursor = body?.next_cursor ?? undefined
    if (!cursor) return rows
  }
  throw new TodoistError(502, 'too_long')
}

export const currentUser = async (api: Api): Promise<TodoistUser> => {
  const user = await get<TodoistUser | null>(api, '/user')

  if (typeof user?.id !== 'string' || typeof user.email !== 'string') {
    throw new TodoistError(502, 'user')
  }

  return user
}

export const listProjects = async (api: Api) =>
  (await all<TodoistProject>(api, '/projects', {})).filter(
    (project) => !project.is_archived && !project.is_deleted,
  )

export const getProject = (api: Api, id: string) =>
  get<TodoistProject>(api, `/projects/${pathId(id)}`)

export const listSections = (api: Api, projectId: string) =>
  all<TodoistSection>(api, '/sections', { project_id: pathId(projectId) })

export const projectTasks = (api: Api, projectId: string) =>
  all<TodoistTask>(api, '/tasks', { project_id: pathId(projectId) })

/** One page of open tasks, by place or by a filter written in Todoist's own language. */
export async function taskPage(
  api: Api,
  query: {
    projectId?: string
    sectionId?: string
    label?: string
    filter?: string
    cursor?: string
  },
): Promise<{ tasks: TodoistTask[]; cursor: string | null }> {
  const place = {
    project_id: query.projectId,
    section_id: query.sectionId,
    cursor: query.cursor,
    limit: 50,
  }
  const body = await (query.filter
    ? get<Page<TodoistTask>>(api, '/tasks/filter', { ...place, query: query.filter })
    : get<Page<TodoistTask>>(api, '/tasks', { ...place, label: query.label }))

  if (!Array.isArray(body?.results)) throw new TodoistError(502, 'shape')

  return { tasks: body.results, cursor: body.next_cursor ?? null }
}

/** An open task; null when Todoist has none, which is also what a completed one answers. */
export async function openTask(api: Api, id: string): Promise<TodoistTask | null> {
  try {
    const task = await get<TodoistTask>(api, `/tasks/${pathId(id)}`)

    return task.is_deleted ? null : task
  } catch (error) {
    if (error instanceof TodoistError && error.status === 404) return null
    throw error
  }
}

export const completedTasks = (
  api: Api,
  projectId: string | undefined,
  since: number,
  until: number,
) =>
  all<TodoistTask>(api, '/tasks/completed/by_completion_date', {
    since: new Date(Math.max(since, until - COMPLETED_DAYS * DAY_MS)).toISOString(),
    until: new Date(until).toISOString(),
    project_id: projectId,
  })

export type TodoistCommand = {
  type:
    | 'item_add'
    | 'item_update'
    | 'item_move'
    | 'item_close'
    | 'item_complete'
    | 'item_uncomplete'
    | 'item_delete'
  uuid: string
  temp_id?: string
  args: Record<string, unknown>
}

export type CommandResult = { ok: true; id: string | null } | { ok: false; error: TodoistError }

export const MAX_COMMANDS = 100

export const command = (
  type: TodoistCommand['type'],
  args: Record<string, unknown>,
  ids: { uuid?: string; tempId?: string } = {},
): TodoistCommand => ({
  type,
  uuid: ids.uuid ?? randomUUID(),
  ...(type === 'item_add' ? { temp_id: ids.tempId ?? randomUUID() } : {}),
  args,
})

function resultOf(
  each: TodoistCommand,
  status: unknown,
  mapping: Record<string, unknown>,
): CommandResult {
  if (status === 'ok') {
    const id = each.temp_id ? mapping[each.temp_id] : null

    return { ok: true, id: typeof id === 'string' ? id : null }
  }
  const failed = status as { http_code?: unknown; error_tag?: unknown } | null | undefined

  return {
    ok: false,
    error: new TodoistError(
      typeof failed?.http_code === 'number' ? failed.http_code : 400,
      typeof failed?.error_tag === 'string' ? failed.error_tag : 'command',
    ),
  }
}

/**
 * Sends the commands together, each with its own result. When the answer is lost they are sent
 * once more with the same ids, and Todoist skips the ones it had already done.
 */
export async function runCommands(api: Api, commands: TodoistCommand[]): Promise<CommandResult[]> {
  if (commands.length === 0) return []
  const ask = () =>
    send(
      '/api/v1/sync',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${api.token}`,
          accept: 'application/json',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ commands: JSON.stringify(commands) }).toString(),
      },
      api.fetch,
    )
  const body = (await ask().catch((error: unknown) => {
    if (error instanceof TodoistError && error.unanswered) return ask()
    throw error
  })) as {
    sync_status?: Record<string, unknown>
    temp_id_mapping?: Record<string, unknown>
  } | null

  if (!body?.sync_status) throw new TodoistError(502, 'shape')
  const { sync_status: statuses, temp_id_mapping: mapping = {} } = body

  return commands.map((each) => resultOf(each, statuses[each.uuid], mapping))
}

export async function runCommand(api: Api, each: TodoistCommand): Promise<string | null> {
  const [result] = await runCommands(api, [each])

  if (!result) throw new TodoistError(502, 'shape')
  if (!result.ok) throw result.error

  return result.id
}
