// What a person decides about one Task: which issue it follows, and trying again.
import { AppError } from '@/lib/errors'

import { openLinked } from './open'
import { scopedIssue } from './read'
import { findIssueLink } from './store'
import { ensureTaskLink, taskLinks } from './sync-store'
import { wakeIssueSync } from './sync-sweeper'
import { listTasks, readableTasks } from './task-list'

import type { LinkPlace } from './link'
import type { LinearFetch } from '../linear/api'
import type { Owner } from '../linear/connections'

/** Only the Task's owner changes what is done in its name. */
async function ownTask(place: LinkPlace, userId: string, sessionId: string) {
  const [row] = await readableTasks(place, userId, [sessionId])

  if (!row) throw new AppError(404, 'not_found', 'Task not found')
  if (row.userId !== userId)
    throw new AppError(403, 'forbidden', 'Only the owner of the Task changes this')

  return row
}

const entry = async (owner: Owner, place: LinkPlace, sessionId: string, fetch?: LinearFetch) => ({
  task: (await listTasks(owner, place, { sessionId }, fetch)).tasks[0],
})

const fresh = {
  attempts: 0,
  failingSince: null,
  lastError: null,
  gaveUp: false,
  nextAttemptAt: new Date(0),
}

export async function chooseIssue(
  owner: Owner,
  place: LinkPlace,
  sessionId: string,
  issueId: string | null,
  fetch?: LinearFetch,
) {
  await ownTask(place, owner.userId, sessionId)
  const link = await findIssueLink(place.teamId, place.projectId)

  if (!link) throw new AppError(404, 'not_found', 'This project is not linked to Linear')
  if (issueId)
    await openLinked(owner, place, fetch, (session, scope) => scopedIssue(session, scope, issueId))
  const at = { ...place, sessionId }
  const { generation } = link

  await ensureTaskLink({ ...at, ownerUserId: owner.userId, generation, origin: 'chosen', issueId })
  await taskLinks().updateOne(at, {
    $set: {
      ...fresh,
      issueId,
      unlinked: issueId === null,
      generation,
      origin: 'chosen',
      choose: false,
      seen: null,
    },
  })
  wakeIssueSync()

  return entry(owner, place, sessionId, fetch)
}

export async function retryTask(
  owner: Owner,
  place: LinkPlace,
  sessionId: string,
  fetch?: LinearFetch,
) {
  await ownTask(place, owner.userId, sessionId)
  await taskLinks().updateOne({ ...place, sessionId }, { $set: fresh })
  wakeIssueSync()

  return entry(owner, place, sessionId, fetch)
}
