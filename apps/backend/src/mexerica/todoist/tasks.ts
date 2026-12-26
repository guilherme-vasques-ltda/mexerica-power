// What a Bot does in the person's Todoist. Every call checks, on the server, what this Bot may do
// and that the task, and where it is going, are in projects the person chose.
import { AppError } from '@/lib/errors'

import {
  command,
  COMPLETED_DAYS,
  completedTasks,
  getProject,
  listProjects,
  listSections,
  openTask,
  openToOthers,
  runCommand,
  taskPage,
} from './api'
import { canDelete, canWrite, connected } from './connections'
import { TodoistError } from './http'
import { missing, outside, projectNeeded, refused } from './refusals'
import { fieldArgs, taskView } from './task-view'
import { withToken } from './tokens'

import type { Api, TodoistTask } from './api'
import type { Owner } from './connections'
import type { TodoistConnection } from './store'
import type { Place, TaskFields, TaskQuery } from './task-view'
import type { TodoistDeps } from './tokens'
import type { ConnectionEffect } from '../connection-policy'

const DAY_MS = 86_400_000

export type BotCaller = { owner: Owner; botId: string }

export const allows = (row: TodoistConnection, botId: string, effect: ConnectionEffect) =>
  row.bots.some((grant) => grant.botId === botId && grant.effects.includes(effect))

const reaches = (row: TodoistConnection, projectId: string) =>
  row.allProjects || row.projectIds.includes(projectId)

/** Runs work as this Bot, once its permission and the authorization itself allow the effect. */
export async function asBot<T>(
  caller: BotCaller,
  effect: ConnectionEffect,
  deps: TodoistDeps,
  work: (api: Api, row: TodoistConnection) => Promise<T>,
): Promise<T> {
  const row = await connected(caller.owner, 'bots')

  if (!allows(row, caller.botId, effect)) throw refused()
  if ((effect !== 'read' && !canWrite(row)) || (effect === 'delete' && !canDelete(row))) {
    throw new AppError(
      403,
      'todoist_read_only',
      'The person gave Mexerica read-only access in Todoist. To change tasks they connect again and choose full access.',
    )
  }

  return withToken(row, deps, (token) => work({ token, fetch: deps.fetch }, row))
}

export const projectsFor = (caller: BotCaller, deps: TodoistDeps) =>
  asBot(caller, 'read', deps, async (api, row) => {
    const projects = (await listProjects(api)).filter((project) => reaches(row, project.id))

    return {
      projects: projects.map((project) => ({
        projectId: project.id,
        name: project.name,
        shared: openToOthers(project),
        inbox: project.inbox_project === true,
      })),
      allowed: (['read', 'create', 'edit', 'delete'] as const).filter((effect) =>
        allows(row, caller.botId, effect),
      ),
      readOnly: !canWrite(row),
    }
  })

export const sectionsFor = (caller: BotCaller, projectId: string, deps: TodoistDeps) =>
  asBot(caller, 'read', deps, async (api, row) => {
    if (!reaches(row, projectId)) throw outside()

    return {
      sections: (await listSections(api, projectId)).map((section) => ({
        sectionId: section.id,
        name: section.name,
      })),
    }
  })

export const tasksFor = (caller: BotCaller, query: TaskQuery, deps: TodoistDeps) =>
  asBot(caller, 'read', deps, async (api, row) => {
    if (query.projectId && !reaches(row, query.projectId)) throw outside()
    if (!query.projectId && !row.allProjects) throw projectNeeded()
    if (query.projectId) {
      const project = await getProject(api, query.projectId).catch((error: unknown) => {
        if (error instanceof TodoistError && error.status === 404) return null
        throw error
      })

      if (
        !project ||
        project.id !== query.projectId ||
        project.is_archived ||
        project.is_deleted ||
        project.is_frozen
      ) {
        throw new AppError(404, 'todoist_project_missing', 'This Todoist project is unavailable.')
      }
    }
    const page = await taskPage(api, query)
    // A page may have been in flight when the person switched accounts or withdrew access.
    const current = await connected(caller.owner, 'bots')

    if (
      !current._id.equals(row._id) ||
      current.subject !== row.subject ||
      current.status !== 'active' ||
      !allows(current, caller.botId, 'read')
    )
      throw refused()
    if (query.projectId ? !reaches(current, query.projectId) : !current.allProjects) throw outside()

    // Todoist narrows by project; checked again here, so nothing else ever comes back.
    return {
      tasks: page.tasks
        .filter(
          (task) =>
            !task.checked &&
            !task.is_deleted &&
            !task.completed_at &&
            (!query.projectId || task.project_id === query.projectId),
        )
        .map(taskView),
      nextCursor: page.cursor,
    }
  })

export const completedFor = (
  caller: BotCaller,
  query: { projectId?: string; from: string; to: string },
  deps: TodoistDeps,
) =>
  asBot(caller, 'read', deps, async (api, row) => {
    const from = Date.parse(query.from)
    const to = Date.parse(query.to)

    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
      throw new AppError(400, 'invalid_request', 'Give a start before the end')
    }
    if (to - from > COMPLETED_DAYS * DAY_MS) {
      throw new AppError(400, 'todoist_window', `Ask for at most ${String(COMPLETED_DAYS)} days`)
    }
    if (query.projectId && !reaches(row, query.projectId)) throw outside()
    const tasks = await completedTasks(api, query.projectId, from, to)

    return { tasks: tasks.filter((task) => reaches(row, task.project_id)).map(taskView) }
  })

/** An open task in a chosen project. */
export async function reachable(
  api: Api,
  row: TodoistConnection,
  taskId: string,
): Promise<TodoistTask> {
  const task = await openTask(api, taskId)

  if (!task) throw missing()
  if (!reaches(row, task.project_id)) throw outside()

  return task
}

export const taskFor = (caller: BotCaller, taskId: string, deps: TodoistDeps) =>
  asBot(caller, 'read', deps, async (api, row) => ({
    task: taskView(await reachable(api, row, taskId)),
  }))

/** Where a task goes, as Todoist takes it: one of project, section or parent, all checked. */
async function placeArgs(api: Api, row: TodoistConnection, place: Place) {
  const { projectId, sectionId, parentTaskId } = place

  if (parentTaskId) {
    const parent = await reachable(api, row, parentTaskId)

    return { projectId: parent.project_id, args: { parent_id: parent.id } }
  }
  if (!projectId) throw new AppError(400, 'invalid_request', 'Say which project')
  if (!reaches(row, projectId)) throw outside()
  if (!sectionId) return { projectId, args: { project_id: projectId } }
  if (!(await listSections(api, projectId)).some((section) => section.id === sectionId)) {
    throw new AppError(404, 'todoist_section_not_found', 'That section is not in this project')
  }

  return { projectId, args: { section_id: sectionId } }
}

/** A write whose answer never came: the Bot must look before trying again. */
export const unconfirmed = (error: unknown): never => {
  if (error instanceof TodoistError && error.unanswered) {
    throw new AppError(
      502,
      'todoist_unconfirmed',
      'Todoist did not confirm. It may have been done: look at the tasks before trying again.',
    )
  }
  throw error
}

export const createFor = (
  caller: BotCaller,
  input: Place & TaskFields & { title: string },
  deps: TodoistDeps,
) =>
  asBot(caller, 'create', deps, async (api, row) => {
    const place = await placeArgs(api, row, input)
    const taskId = await runCommand(
      api,
      command('item_add', { ...fieldArgs(input), project_id: place.projectId, ...place.args }),
    ).catch(unconfirmed)

    return { taskId, projectId: place.projectId, created: true }
  })

export const editFor = (
  caller: BotCaller,
  input: TaskFields & { taskId: string },
  deps: TodoistDeps,
) =>
  asBot(caller, 'edit', deps, async (api, row) => {
    const task = await reachable(api, row, input.taskId)
    const args = fieldArgs(input)

    if (Object.keys(args).length === 0) {
      throw new AppError(400, 'invalid_request', 'Say what to change')
    }
    await runCommand(api, command('item_update', { id: task.id, ...args })).catch(unconfirmed)

    return { before: taskView(task), changed: Object.keys(args) }
  })

export const completeFor = (caller: BotCaller, taskId: string, deps: TodoistDeps) =>
  asBot(caller, 'edit', deps, async (api, row) => {
    const task = await reachable(api, row, taskId)

    await runCommand(api, command('item_close', { id: task.id })).catch(unconfirmed)

    return {
      taskId,
      completed: true,
      ...(task.due?.is_recurring
        ? { note: 'It repeats, so Todoist moved it to its next date.' }
        : {}),
    }
  })

/** Todoist does not open a completed task by id, so it is found among the recent ones. */
export const reopenFor = (caller: BotCaller, taskId: string, deps: TodoistDeps) =>
  asBot(caller, 'edit', deps, async (api, row) => {
    const now = deps.now?.() ?? Date.now()
    const task = (await completedTasks(api, undefined, 0, now + DAY_MS)).find(
      (each) => each.id === taskId,
    )

    if (!task) {
      throw new AppError(
        404,
        'todoist_item_not_found',
        `No task with this id was completed in the last ${String(COMPLETED_DAYS)} days`,
      )
    }
    if (!reaches(row, task.project_id)) throw outside()
    await runCommand(api, command('item_uncomplete', { id: task.id })).catch(unconfirmed)

    return { taskId, completed: false }
  })

export const moveFor = (caller: BotCaller, input: Place & { taskId: string }, deps: TodoistDeps) =>
  asBot(caller, 'edit', deps, async (api, row) => {
    const task = await reachable(api, row, input.taskId)
    const place = await placeArgs(api, row, input)

    await runCommand(api, command('item_move', { id: task.id, ...place.args })).catch(unconfirmed)

    return {
      taskId: task.id,
      from: {
        projectId: task.project_id,
        sectionId: task.section_id,
        parentTaskId: task.parent_id,
      },
      projectId: place.projectId,
    }
  })
