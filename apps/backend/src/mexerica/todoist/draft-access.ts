import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import { ownAccountBot } from '../account-bot'
import { MAX_ACCOUNT_BOTS } from '../account-bots'
import { NOT_BERGA } from '../berga/marker'
import { CONNECTION_EFFECTS } from '../connection-policy'

import { isTodoistId } from './api'
import {
  accessRevision,
  accountView,
  canDelete,
  canWrite,
  connected,
  MAX_PROJECTS,
  projectsOf,
} from './connections'
import { todoistConnections } from './store'

import type { Owner } from './connections'
import type { TodoistDeps } from './tokens'
import type { ConnectionEffect } from '../connection-policy'

type Choice = {
  channelId: string
  botId: string
  projectId: string
  revision: string
  effects: ConnectionEffect[]
}

const changed = () =>
  new AppError(409, 'connection_policy_changed', 'Access changed; review the current access')

/** Save the reviewed change as one write. Other Bots' effects and existing projects stay put. */
export async function saveDraftAccess(owner: Owner, choice: Choice, deps: TodoistDeps) {
  const { channelId, botId, projectId, effects } = choice
  const account = await connected(owner, 'bots')

  if (account.status !== 'active' || accessRevision(account) !== choice.revision) throw changed()
  if (
    !account.bots.some((grant) => grant.botId === botId) &&
    account.bots.length >= MAX_ACCOUNT_BOTS
  )
    throw changed()
  if (!effects.includes('read') || !isTodoistId(projectId))
    throw new AppError(400, 'invalid_request', 'Choose a project and allow reading')

  const allowed = CONNECTION_EFFECTS.filter(
    (effect) =>
      effects.includes(effect) &&
      (effect === 'read' || (effect === 'delete' ? canDelete(account) : canWrite(account))),
  )

  if (
    !account.allProjects &&
    !account.projectIds.includes(projectId) &&
    account.projectIds.length >= MAX_PROJECTS
  )
    throw new AppError(409, 'todoist_too_many', 'Too many Todoist projects')

  const projects = await projectsOf(owner, 'bots', deps)

  if (!projects.some((row) => row.id === projectId))
    throw new AppError(404, 'todoist_project_missing', 'Choose an open Todoist project')

  const privateChat = await agentConversations().findOne(
    {
      sessionId: channelId,
      userId: owner.userId,
      teamId: owner.teamId,
      kind: 'channel',
      generalAccess: 'none',
      participantIds: { $not: { $elemMatch: { $ne: owner.userId } } },
      agentSessionIds: [botId],
      archivedAt: { $exists: false },
      external: { $exists: false },
      externalBotDirectLink: { $exists: false },
      group: { $ne: true },
    },
    { projection: { _id: 1 } },
  )

  if (
    !privateChat ||
    !(await ownAccountBot(owner, botId)) ||
    !(await agentConversations().findOne(
      {
        sessionId: botId,
        userId: owner.userId,
        teamId: owner.teamId,
        ...NOT_BERGA,
      },
      { projection: { _id: 1 } },
    ))
  ) {
    throw new AppError(400, 'todoist_bot_invalid', 'Choose a private conversation with your Bot')
  }

  const {
    _id,
    membership,
    subject,
    email,
    status,
    scopes,
    bots,
    newBots,
    allProjects,
    projectIds,
  } = account
  const next = await todoistConnections().findOneAndUpdate(
    {
      _id,
      membership,
      subject,
      email,
      status,
      scopes,
      bots,
      allProjects,
      projectIds,
      newBots: newBots ?? { $exists: false },
    },
    {
      $set: {
        bots: [...bots.filter((grant) => grant.botId !== botId), { botId, effects: allowed }],
        projectIds: allProjects ? projectIds : [...new Set([...projectIds, projectId])],
        updatedAt: new Date(),
      },
    },
    { returnDocument: 'after' },
  )

  if (!next) throw changed()

  return accountView(next)
}
