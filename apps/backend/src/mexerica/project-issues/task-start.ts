// Starting a private Task on an issue, with one of the person's Bots. No team workspace binding is
// needed: the issue is read as the person reads the board.
import { getConversation } from '@/lib/agent/db'
import { loadLinks } from '@/lib/agent/db/resource-links'

import { operationClientId } from '../linear/links'
import { prepareLinkedTask, queueTaskRequest, wakeTaskRequest } from '../linear/task-delivery'
import { currentTaskOwner, taskDestination, taskOptions } from '../linear/task-destination'

import { scopedIssue } from './read'
import { withSession, issueNotFound } from './session'
import { findIssueLink } from './store'
import { ensureTaskLink, taskLinks } from './sync-store'
import { wakeIssueSync } from './sync-sweeper'
import { isOpen } from './sync-trabalho'
import { effectiveIssue, sessionsNaming } from './task-issue'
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
export type StartInput = {
  /** The app's own id for this start: the same one again is the same Task. */
  id: string
  botId: string
  request: string
  locale?: string
  another?: boolean
}

async function openOnIssue(place: LinkPlace, userId: string, orgId: string, issueId: string) {
  const sessions = await sessionsNaming(place, orgId, issueId)
  const rows = await readableTasks(place, userId, sessions)
  const ledger = await taskLinks()
    .find({ ...place, sessionId: { $in: sessions } })
    .toArray()
  const bySession = new Map(ledger.map((task) => [task.sessionId, task]))

  return rows.find(
    (row) =>
      row.userId === userId &&
      isOpen(row) &&
      effectiveIssue(row, bySession.get(row.sessionId), orgId) === issueId,
  )
}

/** The Bots of the person that can take an issue, by the same rule starting one checks. */
export async function startBots(person: Owner, place: LinkPlace) {
  const link = await findIssueLink(place.teamId, place.projectId)

  if (!link) throw issueNotFound()
  const owner = await currentTaskOwner(person.teamId, person.userId)
  const account = await viewerAccount(person, link.orgId)

  if (!account) throw issueNotFound()

  return { bots: (await taskOptions(owner, account.id)).bots }
}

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
  const sessionId = operationClientId({
    opKey: `${place.teamId}/${place.projectId}`,
    turnKey: owner.userId,
    callNo: 1,
    argsHash: `${issue.id}/${input.id}`,
  })
  const before = await getConversation(sessionId, owner.userId, owner.teamId)

  if (before) await loadLinks([before])
  // Only a start whose request never left is sent again, under the same ids.
  if (before && (before.messageCount > 0 || before.archivedAt)) return { sessionId, existing: true }
  if (!before && !input.another) {
    const open = await openOnIssue(place, owner.userId, link.orgId, issue.id)

    if (open) return { sessionId: open.sessionId, existing: true }
  }
  const { bot } = await taskDestination(owner, account.id, {
    projectId: place.projectId,
    botId: input.botId,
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

  return { sessionId, existing: Boolean(before) }
}
