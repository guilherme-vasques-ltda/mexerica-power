// The reads the Inbox makes at Asana, checked row by row. A row that is not understood is counted,
// so the answer is never reported as whole without it.
import { InboxError } from '../types'

import { read } from './http'

import type { InboxDeps } from '../types'

const PAGE = 100

export type AsanaWorkspace = { gid: string; name: string }

export type AsanaTask = {
  gid: string
  name: string
  createdAt: string
  modifiedAt: string
  projects: string[]
  dueOn?: string
  dueAt?: string
  url: string
}

export type AsanaStory = {
  gid: string
  kind: string
  at: string
  by?: { gid: string; name: string }
  assignee?: string
  text: string
}

/** `late`: pages were left unread because the round ran out of time. `skipped`: a row was not understood. */
export type Page<T> = { rows: T[]; whole: boolean; late?: boolean; skipped?: boolean }

type Row = Record<string, unknown>

const record = (value: unknown): Row | null =>
  typeof value === 'object' && value !== null ? (value as Row) : null
const text = (value: unknown): value is string => typeof value === 'string'
const time = (value: unknown): value is string => text(value) && !Number.isNaN(Date.parse(value))

export const isGid = (value: unknown): value is string => text(value) && /^\d{1,32}$/u.test(value)

/** The two ids of an item's ref. */
export function taskOf(ref: string) {
  const [workspaceGid, taskGid, ...rest] = ref.split(':')

  if (!isGid(workspaceGid) || !isGid(taskGid) || rest.length) throw new InboxError('access')

  return { workspaceGid, taskGid }
}

/** Who the task is with now; `InboxError` when the person no longer sees it. */
export async function assigneeOf(taskGid: string, token: string, deps: InboxDeps) {
  const { data } = await read(`/api/1.0/tasks/${taskGid}?opt_fields=assignee`, token, deps)
  const gid = record(record(data)?.assignee)?.gid

  return isGid(gid) ? gid : undefined
}

/** Reads up to `max` pages, none begun past `deadline`; what is left makes the answer not whole. */
async function pages<T>(
  path: string,
  token: string,
  deps: InboxDeps,
  parse: (row: Row) => T | null,
  max: number,
  deadline?: number,
): Promise<Page<T>> {
  const rows: T[] = []
  let offset: string | undefined
  let skipped = false
  const answer = (whole: boolean) => ({
    rows,
    whole: whole && !skipped,
    ...(skipped && { skipped }),
  })

  for (let page = 0; page < max; page++) {
    if (page && deadline && Date.now() > deadline) return { ...answer(false), late: true }
    const next = offset ? `&offset=${encodeURIComponent(offset)}` : ''
    const body = await read(`/api/1.0${path}${next}`, token, deps)

    if (!Array.isArray(body.data)) throw new InboxError('failed')
    for (const each of body.data) {
      const row = record(each)
      const parsed = row && parse(row)

      if (parsed) rows.push(parsed)
      else skipped = true
    }
    const following = record(body.next_page)?.offset

    if (!text(following)) return answer(true)
    offset = following
  }

  return answer(false)
}

const workspace = (row: Row): AsanaWorkspace | null =>
  isGid(row.gid) && text(row.name) ? { gid: row.gid, name: row.name } : null

function task(row: Row): AsanaTask | null {
  const { gid, name, created_at: createdAt, modified_at: modifiedAt, permalink_url: url } = row

  if (!isGid(gid) || !text(name) || !time(createdAt) || !time(modifiedAt) || !text(url)) return null
  const projects = Array.isArray(row.projects) ? row.projects : []

  return {
    gid,
    name,
    createdAt,
    modifiedAt,
    url,
    projects: projects.flatMap((each) => {
      const project = record(each)

      return text(project?.name) ? [project.name] : []
    }),
    ...(text(row.due_on) && /^\d{4}-\d{2}-\d{2}$/u.test(row.due_on) && { dueOn: row.due_on }),
    ...(time(row.due_at) && { dueAt: row.due_at }),
  }
}

function story(row: Row): AsanaStory | null {
  const { gid, created_at: at, resource_subtype: kind } = row

  if (!isGid(gid) || !time(at) || !text(kind)) return null
  const by = record(row.created_by)
  const assignee = record(row.assignee)?.gid

  return {
    gid,
    kind,
    at,
    text: text(row.text) ? row.text : '',
    ...(isGid(by?.gid) && { by: { gid: by.gid, name: text(by.name) ? by.name : '' } }),
    ...(isGid(assignee) && { assignee }),
  }
}

export const listWorkspaces = (token: string, deps: InboxDeps, deadline?: number) =>
  pages(`/workspaces?limit=${PAGE}`, token, deps, workspace, 2, deadline)

const TASK_FIELDS = 'name,created_at,modified_at,due_on,due_at,permalink_url,projects.name'

/** The person's open tasks in one workspace. No search, which paid plans alone have. */
export const listTasks = (
  workspaceGid: string,
  token: string,
  deps: InboxDeps,
  deadline?: number,
) =>
  pages(
    `/tasks?assignee=me&workspace=${workspaceGid}&completed_since=now&limit=${PAGE}&opt_fields=${TASK_FIELDS}`,
    token,
    deps,
    task,
    3,
    deadline,
  )

const STORY_FIELDS = 'created_at,resource_subtype,created_by.name,assignee,text'

/**
 * The newest stories of one task, each once, or with `after` the oldest ones made since then.
 * Comments alone leave out who was assigned, so the whole feed is read unless only comments are
 * wanted.
 */
export async function listStories(
  taskGid: string,
  token: string,
  deps: InboxDeps,
  {
    commentsOnly = false,
    limit = PAGE,
    pages: most = 1,
    deadline,
    after,
  }: {
    commentsOnly?: boolean
    limit?: number
    pages?: number
    deadline?: number
    after?: string
  } = {},
): Promise<Page<AsanaStory>> {
  const only = commentsOnly ? '&resource_subtype=comment_added' : ''
  const order = after
    ? `sort_ascending=true&created_after=${encodeURIComponent(after)}`
    : 'sort_ascending=false'
  const found = await pages(
    `/tasks/${taskGid}/stories?${order}&limit=${limit}&opt_fields=${STORY_FIELDS}${only}`,
    token,
    deps,
    story,
    most,
    deadline,
  )

  return { ...found, rows: [...new Map(found.rows.map((each) => [each.gid, each])).values()] }
}
