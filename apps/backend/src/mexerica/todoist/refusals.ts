// The answers a Bot gets when the person did not allow something, or when it cannot be found.
import { AppError } from '@/lib/errors'

export const refused = () =>
  new AppError(
    403,
    'todoist_not_allowed',
    'This Bot is not allowed to do this in Todoist. The person allows it on the Todoist page in Connectors.',
  )

export const outside = () =>
  new AppError(
    403,
    'todoist_project_not_allowed',
    'That is not in a Todoist project the person chose for their Bots. They choose projects on the Todoist page in Connectors.',
  )

/** Searching the whole account would tell, by its pages alone, what the other projects hold. */
export const projectNeeded = () =>
  new AppError(
    400,
    'todoist_project_needed',
    'The person chose only some projects: give projectId, one project at a time.',
  )

export const missing = () =>
  new AppError(404, 'todoist_item_not_found', 'No open task with this id was found in Todoist')
