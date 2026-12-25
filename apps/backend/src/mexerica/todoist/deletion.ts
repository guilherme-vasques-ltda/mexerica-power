// Deleting a Todoist task for a Bot. There is no undo, so what goes is read whole before the person is
// asked, and again after they agree.
import { AppError } from '@/lib/errors'

import { command, getProject, projectTasks, runCommand } from './api'
import { asBot, reachable, unconfirmed } from './tasks'

import type { Api } from './api'
import type { TodoistConnection } from './store'
import type { BotCaller } from './tasks'
import type { TodoistDeps } from './tokens'

/** What a deletion takes with it: the task, where it is, and every open task under it. */
export type DeleteTarget = { title: string; project: string; subtasks: number }

async function deletionOf(api: Api, row: TodoistConnection, taskId: string) {
  const task = await reachable(api, row, taskId)
  const [project, tasks] = await Promise.all([
    getProject(api, task.project_id),
    projectTasks(api, task.project_id),
  ])
  const under = new Set([task.id])

  // A subtask may be listed before its parent, so this goes on until nothing new is found.
  for (let before = 0; before < under.size;) {
    before = under.size
    for (const each of tasks) if (each.parent_id && under.has(each.parent_id)) under.add(each.id)
  }
  const target: DeleteTarget = {
    title: task.content,
    project: project.name,
    subtasks: under.size - 1,
  }

  return {
    target,
    shown: JSON.stringify([
      task.content,
      task.project_id,
      [...under].toSorted((a, b) => Number(a > b) - Number(a < b)),
    ]),
  }
}

/** Deletes one task for good, only after `confirm` says the person agreed to this very task. */
export async function deleteFor(
  caller: BotCaller,
  taskId: string,
  confirm: (target: DeleteTarget) => Promise<void>,
  deps: TodoistDeps,
) {
  const { target, shown } = await asBot(caller, 'delete', deps, (api, row) =>
    deletionOf(api, row, taskId),
  )

  await confirm(target)

  // The person may have taken the permission away, or the task changed, while the card was open.
  return asBot(caller, 'delete', deps, async (api, row) => {
    if ((await deletionOf(api, row, taskId)).shown !== shown) {
      throw new AppError(
        409,
        'todoist_task_changed',
        'The task or its subtasks changed while the person was deciding, so nothing was deleted. Ask again.',
      )
    }
    await runCommand(api, command('item_delete', { id: taskId })).catch(unconfirmed)

    return { taskId, deleted: true, title: target.title, subtasks: target.subtasks }
  })
}
