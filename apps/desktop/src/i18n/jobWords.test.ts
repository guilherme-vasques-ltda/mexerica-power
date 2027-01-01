// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { android, APPS, desktop, ENTRY, ios } from './loadAppTextsForTest.ts'

// A task is what a person does; a job is what a Bot does (DESIGN.md §7.2).
const TASK = /\b(?:sub-?)?tasks?\b/iu
const PERSONAL_WORD: Record<string, RegExp> = {
  'pt-BR': /taref/iu,
  'pt-PT': /taref/iu,
  es: /tarea/iu,
  'es-AR': /tarea/iu,
  fr: /t[âa]che/iu,
  it: /\bcompit[oi]\b|sotto-?attività/iu,
  de: /aufgabe/iu,
  pl: /zada[nń]/iu,
  ru: /задач/iu,
  uk: /завдан/iu,
  id: /\btugas/iu,
  ja: /タスク/u,
  ko: /태스크/u,
  th: /ทาสก์|งานย่อย/u,
  'zh-CN': /任务/u,
  'zh-TW': /任務/u,
  hi: /टास्क/u,
  bn: /টাস্ক/u,
  ur: /ذیلی کام/u,
  gn: /embiaporã|tarea/iu,
}

/** Texts whose task belongs to a person or to another product, or is the everyday word. */
const PERSONAL: Record<string, string[]> = {
  desktop: [
    'Add a task to your list',
    'Change one of your tasks',
    'See your tasks',
    'A conversation or task in the check is not available to you.',
    'Add a task',
    'All tasks in “{name}” will move to Inbox. No tasks will be deleted.',
    'Another comment on this task is not confirmed yet. Look in Asana before trying again.',
    'Assign task',
    'Authorize Nuphos to read and create tasks in your Asana account so it can open, comment on, and complete them.',
    'Cancel task',
    'Cancelling closes this task for both people.',
    'Change a Todoist task',
    'Changes, moves, completes and reopens tasks. Completing one completes its subtasks.',
    'Checking task creation…',
    'Choose at least one project, or your Bots will see no tasks.',
    'Closed tasks',
    'Comment as {account} on {task}, {project}',
    'Commenting does not complete the task.',
    'Complete a Todoist task',
    'Complete task',
    'Completing a task here also completes its subtasks in Todoist.',
    'Copied to My tasks: {n}',
    'Could not assign the task. Check the recipient and try again.',
    'Could not check meeting tasks',
    'Could not create the task',
    'Could not load your tasks.',
    'Create a Todoist task',
    'Create and assign tasks in your plans.',
    'Create and complete tasks in your lists.',
    'Create and update tasks and projects.',
    'Create task',
    'Creates tasks and subtasks.',
    'Date that My tasks cannot keep',
    'Delete a Todoist task',
    'Delete task',
    'Deletes tasks for good. The Bot always asks you in the conversation first.',
    'Discard the unsaved changes to this task?',
    'Done occurrence of a repeating task.',
    'Edit task details',
    'Keep task',
    'Keeps one Todoist project and one list of My tasks equal, both ways, about every 2 minutes.',
    'List in My tasks',
    'Loading my tasks…',
    'Looks only at your own conversations, notes and tasks, with no code. If nothing changed, the Bot is not woken and no tokens are spent.',
    'Move a Todoist task',
    'Move tasks and delete list',
    'No open tasks. Create one in My tasks first.',
    'My tasks filters',
    'My tasks has no room for all of this. Choose a smaller project.',
    'My tasks is full. Delete some tasks to receive the rest.',
    'My tasks is not available for this account and team.',
    'My tasks needs a connection. No tasks are saved on this device.',
    'My tasks',
    'New shared task',
    'New task|personalTasks',
    'No running tasks',
    'No shared tasks here.',
    'No stopped tasks',
    'No task is deleted. Each side keeps its own and stops following the other.',
    'No tasks in this view.',
    'Notes or Tasks are turned off for you.',
    'Notify me when this task is done',
    'Only you and the person you choose can see this task.',
    'Open task|personalTasks',
    'Projects & tasks',
    'Read Todoist tasks',
    'Read a Todoist task',
    'Read only whether this task is done, to test the check.',
    'Reconnect to view shared tasks.',
    'Recreate task',
    'Recreate task?',
    'Reopen a Todoist task',
    'Removed task',
    'Repeating task',
    'Repeating tasks, subtasks and appointments stay out of the sync.',
    'See completed Todoist tasks',
    'Show open tasks only in Todoist project {project}. Tell me if there is another page.',
    'The task or the account changed. Nothing was sent.',
    'This account can no longer comment on that task.',
    'View open tasks',
    'Sees the tasks and sections of the chosen projects, completed ones too.',
    'Shared tasks are unavailable.',
    'Shared tasks',
    'Start task|shared-task',
    'Subtask|todoist',
    'Sync with My tasks',
    'Task Definition',
    'Task ID|ecs',
    'Task ID|personalTasks',
    'Task assigned',
    'Task assigned. See Assigned by me.',
    'Task cancelled',
    'Task changed',
    'Task completed',
    'Task created',
    'Task details',
    'Task organizer (GTD)',
    'Task started',
    'Task updated: {title}',
    'Tasks & projects.',
    'Tasks and projects.',
    'Tasks in sync: {n}',
    'Tasks|ecs',
    'Task|personalTasks',
    'Text too long for My tasks',
    'The Todoist project was deleted or archived. My tasks kept everything.',
    'See how many runs could be skipped if the Agent only ran when a task you choose is done. The Agent keeps running and using AI during the test.',
    'The list in My tasks was deleted. Todoist kept everything.',
    'The sync stops. No task is deleted in Todoist or in My tasks.',
    'The task changed or is no longer available. Review its current state.',
    'The trial stopped because the automation, task or access changed.',
    'The task for this next step was deleted. Create a new one?',
    'This list has tasks. Move them to Inbox before deleting the list.',
    'This task could not be opened',
    'This task is already done, so a check on it would not wake the Agent again. Choose the next task to watch.',
    'The Todoist project is now shared with other people, so the sync stopped. My tasks kept everything.',
    'You chose read-only access in Todoist, so Bots cannot change tasks. Sign in again and choose full access.',
    'You have reached the personal tasks pilot limit.',
    'Your Bots look after your Todoist tasks. You can also keep a project equal to My tasks.',
    'Your Bots lose access to Todoist right away. No task is deleted, and the sync does not change.',
    'Your private to-do list, with a quick task to the Inbox.',
    'Your tasks of the day, without AI. Shown less often while unread.',
    '{n} tasks',
  ],
  ios: [
    'Add a task to your list',
    'Change one of your tasks',
    'See your tasks',
    'Asana is connected. Please list up to three of my open tasks.',
    'Change a Todoist task',
    'Complete a Todoist task',
    'Create a Todoist task',
    'Delete a Todoist task',
    'Move a Todoist task',
    'My tasks',
    'Projects & tasks',
    'Read Todoist tasks',
    'Read a Todoist task',
    'Reopen a Todoist task',
    'See completed Todoist tasks',
    'Task updated: %@',
    'Tasks and projects.',
    'bot.role.prontopera',
    'see which tasks are on your plate',
  ],
  android: [
    'mexerica_tool_personal_task_create',
    'mexerica_tool_personal_task_update',
    'mexerica_tool_personal_tasks_list',
    'mexerica_alone_my_tasks',
    'mexerica_alone_task_updated',
    'mexerica_catalog_grid_line_tasks',
    'mexerica_catalog_grid_title_tasks',
    'mexerica_role_prontopera',
    'mexerica_tool_todoist_complete_task',
    'mexerica_tool_todoist_completed',
    'mexerica_tool_todoist_create_task',
    'mexerica_tool_todoist_delete_task',
    'mexerica_tool_todoist_edit_task',
    'mexerica_tool_todoist_move_task',
    'mexerica_tool_todoist_reopen_task',
    'mexerica_tool_todoist_task',
    'mexerica_tool_todoist_tasks',
    'onboarding_task_asana',
    'onboarding_tools_projects',
    'onboarding_try_prompt_asana',
  ],
}

const JOB = /\bjobs?\b/iu
/** Kubernetes jobs and the sample prompt keep their own word. */
const OTHER_JOBS =
  /CronJob|Jobs History|DNS-1123|^Could not load Jobs|^Trigger job$|^Migrate the billing jobs$/u

for (const [app, texts] of Object.entries({ desktop: desktop(), ios: ios(), android: android() })) {
  test(`${app}: English says "task" only for what a person does`, () => {
    const found = texts.filter(({ english }) => TASK.test(english)).map(({ id }) => id)

    assert.deepEqual(found.sort(), [...PERSONAL[app]!].sort())
  })

  test(`${app}: no language uses the personal word for a Bot's job`, () => {
    const found = texts
      .filter(({ id, english }) => JOB.test(english) && !TASK.test(english) && !OTHER_JOBS.test(id))
      .flatMap(({ id, translations }) =>
        Object.entries(translations).flatMap(([locale, all]) =>
          all.some((text) => PERSONAL_WORD[locale]!.test(text)) ? [`${locale}: ${id}`] : [],
        ),
      )

    assert.deepEqual(found, [])
  })
}

/** A to-do list and a meeting's action items, which English does not call tasks. */
const PERSONAL_IN_PORTUGUESE = [
  'mexerica_tool_updating_todos',
  'onboarding_notifications_standup_done',
]

test('android: Portuguese says "tarefa" only for what a person does', () => {
  const personal = new Set([...PERSONAL.android!, ...PERSONAL_IN_PORTUGUESE])

  for (const qualifier of ['pt', 'pt-rBR']) {
    const dir = join(APPS, `android/app/src/main/res/values-${qualifier}`)
    const found = readdirSync(dir)
      .filter((name) => name.endsWith('.xml'))
      .flatMap((name) => [...readFileSync(join(dir, name), 'utf8').matchAll(ENTRY)])
      .filter(([, , id, text]) => PERSONAL_WORD['pt-BR']!.test(text!) && !personal.has(id!))
      .map(([, , id]) => id)

    assert.deepEqual(found, [], qualifier)
  }
})
