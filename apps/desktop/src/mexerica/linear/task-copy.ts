import { linearError } from '../../../shared/mexerica/linear.ts'
import { parseAtlasError } from '../../api/errors.ts'
import { t } from '../../i18n/index.ts'

import { linearErrorText } from './copy.ts'

/** What the dialog does after a refusal: check the issue again, let the person retry, or stop. */
export type LinearTaskNext = 'check' | 'retry' | 'stop'
export type LinearTaskProblem = { text: string; next: LinearTaskNext }

const CHECK = new Set([
  'linear_task_draft_expired',
  'linear_task_source_changed',
  'linear_task_destination_unavailable',
  'linear_task_already_confirmed',
])
const RETRY = new Set([
  'linear_task_busy',
  'linear_task_delivery_unavailable',
  'linear_rate_limited',
  'linear_failed',
])

function taskText(code: string): string {
  switch (code) {
    case 'linear_task_draft_expired':
      return t('This draft expired. Check the issue again to continue.')
    case 'linear_task_source_changed':
      return t('The issue or the Linear account changed. Check again to continue.')
    case 'linear_task_issue_unavailable':
      return t('This Linear account can no longer see this issue.')
    case 'linear_task_destination_unavailable':
      return t('That Project or Bot is no longer available. Check again and choose another.')
    case 'linear_task_busy':
      return t('A Task for this issue is already starting. Wait a moment and try again.')
    case 'linear_task_already_confirmed':
      return t('A Task for this issue already started. Check again to open it.')
    case 'linear_task_delivery_unavailable':
      return t('The Task could not start right now. Try again in a moment.')
    default:
      return linearErrorText(linearError(code))
  }
}

/** Why previewing or starting the Task did not work, in the app's language. Never the raw code. */
export function linearTaskProblem(err: unknown): LinearTaskProblem {
  const { code } = parseAtlasError(err)
  const known = code?.startsWith('linear_') ? code : 'linear_failed'

  if (CHECK.has(known)) return { text: taskText(known), next: 'check' }

  return { text: taskText(known), next: RETRY.has(known) ? 'retry' : 'stop' }
}
