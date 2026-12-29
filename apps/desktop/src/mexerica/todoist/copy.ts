import { t } from '../../i18n/index.ts'

import type {
  TodoistError,
  TodoistField,
  TodoistHeld,
  TodoistProblem,
} from '../../../shared/mexerica/todoist.ts'

import type { EffectHints } from '../ConnectionPolicyConfirm'

/** What each action does in Todoist; deleting asks again in the conversation. */
export const todoistHints = (): EffectHints => ({
  read: t('Sees the tasks and sections of the chosen projects, completed ones too.'),
  create: t('Creates tasks and subtasks.'),
  edit: t('Changes, moves, completes and reopens tasks. Completing one completes its subtasks.'),
  delete: t('Deletes tasks for good. The Bot always asks you in the conversation first.'),
})

export const todoistDescription = () =>
  t('Your Bots look after your Todoist tasks. You can also keep a project equal to My tasks.')

/** Why something with Todoist did not work, in the app's language. */
export function todoistErrorText(reason: TodoistError): string {
  switch (reason) {
    case 'canceled':
      return t('The sign-in was canceled in Todoist.')
    case 'expired':
      return t('The sign-in expired. Start again.')
    case 'read_only':
      return t('The sync needs to write in Todoist. Sign in again and choose full access.')
    case 'other_account':
      return t('The sync uses another Todoist account. Turn it off before changing accounts.')
    case 'reconnect':
      return t('Todoist ended the access. Sign in again to continue.')
    case 'changed':
      return t('Something changed in the meantime. Look again.')
    case 'running':
      return t('A sync is running. Try again in a moment.')
    case 'choose_other':
      return t('This project or list is no longer there. Choose another one.')
    case 'shared':
      return t('This project is shared with other people. Choose one that is only yours.')
    case 'full':
      return t('My tasks has no room for all of this. Choose a smaller project.')
    case 'unavailable':
      return t('Not available on this server yet')
    case 'bots_changed':
      return t('Your list of Bots changed. Check it and confirm again.')
    case 'failed':
      return t('Try again in a moment.')
  }
}

/** Why the sync stopped, and that nothing was lost. */
export function todoistProblemText(problem: TodoistProblem): string {
  switch (problem) {
    case 'reconnect':
      return t('Todoist ended the access. Sign in again to continue.')
    case 'project_missing':
      return t('The Todoist project was deleted or archived. My tasks kept everything.')
    case 'project_shared':
      return t(
        'The Todoist project is now shared with other people, so the sync stopped. My tasks kept everything.',
      )
    case 'list_missing':
      return t('The list in My tasks was deleted. Todoist kept everything.')
    case 'tasks_off':
      return t('My tasks is not available for this account and team.')
    case 'full':
      return t('My tasks is full. Delete some tasks to receive the rest.')
    case 'failed':
      return t('Todoist is not answering. Mexerica keeps trying.')
  }
}

export function todoistFieldName(field: TodoistField): string {
  switch (field) {
    case 'title':
      return t('Title')
    case 'notes':
      return t('Notes')
    case 'priority':
      return t('Priority')
    case 'due':
      return t('Deadline')
  }
}

export function todoistHeldText(reason: TodoistHeld['reason']): string {
  switch (reason) {
    case 'repeats':
      return t('Repeating task')
    case 'subtask':
      return t('Subtask|todoist')
    case 'appointment':
      return t('Appointment')
    case 'too_long':
      return t('Text too long for My tasks')
    case 'date':
      return t('Date that My tasks cannot keep')
    case 'refused':
      return t('Todoist did not accept it')
    case 'other':
      return t('Cannot be copied')
  }
}
