import { t } from '../../i18n/index.ts'

/** The question on a Todoist card, shown whole: the task's name and that its subtasks go too. */
export function todoistApprovalQuestion(toolName: string, input: unknown): string | null {
  if (!/(?:^|__|: )todoist_delete_task$/u.test(toolName)) return null
  const title = input && typeof input === 'object' ? (input as { title?: unknown }).title : null

  return typeof title === 'string' && title !== '' ? title : null
}

/** What the chat shows while a Bot uses a Todoist tool, in the app's language. */
export function todoistToolLabel(tool: string): string | null {
  switch (tool) {
    case 'todoist_projects':
      return t('See Todoist projects')
    case 'todoist_sections':
      return t('See Todoist sections')
    case 'todoist_tasks':
      return t('Read Todoist tasks')
    case 'todoist_task':
      return t('Read a Todoist task')
    case 'todoist_completed':
      return t('See completed Todoist tasks')
    case 'todoist_create_task':
      return t('Create a Todoist task')
    case 'todoist_edit_task':
      return t('Change a Todoist task')
    case 'todoist_complete_task':
      return t('Complete a Todoist task')
    case 'todoist_reopen_task':
      return t('Reopen a Todoist task')
    case 'todoist_move_task':
      return t('Move a Todoist task')
    case 'todoist_delete_task':
      return t('Delete a Todoist task')
    default:
      return null
  }
}
