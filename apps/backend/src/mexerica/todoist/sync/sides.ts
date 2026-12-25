// Both sides as they are now: the Todoist project, and the person's list of My tasks.
import {
  completedTasks,
  currentUser,
  getProject,
  openTask,
  openToOthers,
  projectTasks,
} from '../api'
import { TodoistError } from '../http'
import { withToken } from '../tokens'

import { hasList, readTasks, tasksOn } from './local'
import { missingRemotes } from './pairs'

import type { Absent } from './plan-types'
import type { SyncLink, SyncProblem } from './types'
import type { Item } from '../../personal-tasks/model'
import type { Api, TodoistTask } from '../api'
import type { Owner } from '../connections'
import type { TodoistConnection } from '../store'
import type { TodoistDeps } from '../tokens'

const DAY_MS = 86_400_000

/** The round has to stop for a reason the person can act on. */
export class Halted extends Error {
  constructor(readonly problem: SyncProblem) {
    super(problem)
  }
}

export const haltedProblem = (error: unknown) => (error instanceof Halted ? error.problem : null)

export type Sides = {
  items: Item[]
  tasks: TodoistTask[]
  absent: Map<string, Absent>
  zone: string
}

type Scope = Pick<SyncLink, 'listId' | 'pairs'> & { projectId: string; since: number }

async function readProject(api: Api, scope: Scope, now: number) {
  const project = await getProject(api, scope.projectId).catch((error: unknown) => {
    if (error instanceof TodoistError && error.status === 404) return null
    throw error
  })

  if (!project || project.is_archived || project.is_deleted || project.is_frozen) {
    throw new Halted('project_missing')
  }
  // Others could write into the person's own tasks, which their Bots trust, and read what is copied.
  if (openToOthers(project)) throw new Halted('project_shared')
  const tasks = await projectTasks(api, scope.projectId)
  const missing = missingRemotes(scope.pairs, tasks)
  const absent = new Map<string, Absent>()

  if (missing.length > 0) {
    const completed = new Map(
      (await completedTasks(api, scope.projectId, scope.since - DAY_MS, now + DAY_MS)).map(
        (task) => [task.id, task],
      ),
    )

    for (const id of missing) {
      const done = completed.get(id)
      const task = done ? null : await openTask(api, id)

      if (done) absent.set(id, { kind: 'completed', task: done })
      else if (!task) absent.set(id, { kind: 'deleted' })
      else if (task.project_id !== scope.projectId) absent.set(id, { kind: 'moved' })
      else if (task.checked) absent.set(id, { kind: 'completed', task })
      else tasks.push(task)
    }
  }
  const floating = tasks.some((task) => task.due?.date.includes('T') && !task.due.timezone)
  const zone = floating ? (await currentUser(api)).tz_info?.timezone : undefined

  return { project, tasks, absent, zone: zone ?? 'UTC' }
}

/** Both sides now. Todoist first, so the person's latest edit here is the one compared. */
export async function readSides(
  owner: Owner,
  connection: Pick<TodoistConnection, '_id'>,
  scope: Scope,
  deps: TodoistDeps,
) {
  if (!tasksOn(owner)) throw new Halted('tasks_off')
  const now = deps.now?.() ?? Date.now()
  const remote = await withToken(connection, deps, async (token) => {
    try {
      return await readProject({ token, fetch: deps.fetch }, scope, now)
    } catch (error) {
      // Carried past the translation of Todoist's own errors.
      if (error instanceof Halted) return error
      throw error
    }
  })

  if (remote instanceof Halted) throw remote
  const snapshot = await readTasks(owner)

  if (!hasList(snapshot, scope.listId)) throw new Halted('list_missing')

  return { ...remote, items: snapshot.items }
}
