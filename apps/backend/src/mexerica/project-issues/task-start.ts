// Starting a private Task on an issue, with one of the person's Bots. No team workspace binding is
// needed: the issue is read as the person reads the board.
import { operationClientId } from '../linear/links'
import {
  prepareLinkedTask,
  queueTaskRequest,
  taskResourceKey,
  wakeTaskRequest,
} from '../linear/task-delivery'
import { currentTaskOwner, taskDestination } from '../linear/task-destination'

import { scopedIssue } from './read'
import { withSession, issueNotFound } from './session'
import { findIssueLink } from './store'
import { ensureTaskLink } from './sync-store'
import { wakeIssueSync } from './sync-sweeper'
import { isOpen } from './sync-trabalho'
import { readableTasks } from './task-list'
import { viewerAccount } from './viewer'

import type { LinkPlace } from './link'
import type { ScopedIssue } from './scope'
import type { LinearFetch } from '../linear/api'
import type { Owner } from '../linear/connections'

type Started = ScopedIssue & {
  id: string
  identifier: string
  url: string
  state: { type: string }
}
export type StartInput = { botId: string; request: string; locale?: string; another?: boolean }

export async function startFromIssue(
  person: Owner,
  place: LinkPlace,
  issueId: string,
  input: StartInput,
  fetch?: LinearFetch,
) {
  const link = await findIssueLink(place.teamId, place.projectId)

  if (!link) throw issueNotFound()
  const owner = await currentTaskOwner(person.teamId, person.userId)
  const account = await viewerAccount(person, link.orgId)

  if (!account) throw issueNotFound()
  const issue = await withSession(account, link.orgId, fetch, (session) =>
    scopedIssue<Started>(session, link.scope, issueId),
  )
  const key = taskResourceKey(link.orgId, issue.id)
  const mine = (await readableTasks(place, owner.userId)).filter(
    (row) => row.userId === owner.userId && row.linkedResources?.some((each) => each.key === key),
  )
  const open = input.another ? undefined : mine.find(isOpen)

  // A start whose request never left is sent again below, under the same ids.
  if (open && open.messageCount > 0) return { sessionId: open.sessionId, existing: true }
  const { bot } = await taskDestination(owner, account.id, {
    projectId: place.projectId,
    botId: input.botId,
  })
  const sessionId =
    open?.sessionId ??
    operationClientId({
      opKey: `${place.teamId}/${place.projectId}`,
      turnKey: owner.userId,
      callNo: mine.length + 1,
      argsHash: issue.id,
    })
  const source = { issue, scope: { orgId: link.orgId } }
  const request = { projectId: place.projectId, request: input.request, locale: input.locale }

  await prepareLinkedTask(owner, { sessionId }, source, bot, request)
  await ensureTaskLink({
    ...place,
    sessionId,
    ownerUserId: owner.userId,
    generation: link.generation,
    origin: 'issue',
    issueId: issue.id,
  })
  await queueTaskRequest(owner, { sessionId }, source, request, bot.metadata?.locale)
  wakeTaskRequest(owner, sessionId)
  wakeIssueSync()

  return { sessionId, existing: Boolean(open) }
}
