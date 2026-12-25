// A Todoist task as a Bot reads it, and the fields a Bot writes as Todoist takes them.
import type { TodoistTask } from './api'

export type TaskView = ReturnType<typeof taskView>

export const taskView = (task: TodoistTask) => ({
  taskId: task.id,
  projectId: task.project_id,
  sectionId: task.section_id,
  parentTaskId: task.parent_id,
  title: task.content,
  description: task.description,
  // Todoist's API counts the other way round from its own app, where p1 is the most urgent.
  priority: `p${String(5 - task.priority)}`,
  due: task.due && {
    date: task.due.date,
    timezone: task.due.timezone ?? null,
    text: task.due.string ?? null,
    recurring: task.due.is_recurring === true,
  },
  deadline: task.deadline?.date ?? null,
  labels: task.labels,
  completed: task.checked,
  completedAt: task.completed_at,
})

export type TaskFields = {
  title?: string
  description?: string
  priority?: 'p1' | 'p2' | 'p3' | 'p4'
  /** Written as a person would, in Todoist's words; null removes the date. */
  due?: { text: string; language?: string } | null
  deadline?: string | null
  labels?: string[]
}

export const fieldArgs = (fields: TaskFields) => ({
  ...(fields.title === undefined ? {} : { content: fields.title }),
  ...(fields.description === undefined ? {} : { description: fields.description }),
  ...(fields.priority === undefined ? {} : { priority: 5 - Number(fields.priority.slice(1)) }),
  ...(fields.due === undefined
    ? {}
    : {
        due: fields.due && {
          string: fields.due.text,
          ...(fields.due.language ? { lang: fields.due.language } : {}),
        },
      }),
  ...(fields.deadline === undefined
    ? {}
    : { deadline: fields.deadline === null ? null : { date: fields.deadline } }),
  ...(fields.labels === undefined ? {} : { labels: fields.labels }),
})

export type Place = { projectId?: string; sectionId?: string; parentTaskId?: string }

export type TaskQuery = {
  projectId?: string
  sectionId?: string
  label?: string
  filter?: string
  cursor?: string
}
