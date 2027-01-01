// What must still be true right before anything is written to Linear, checked in order, live.
import { agentConversations } from '@/lib/agent/db'
import { credentialSource } from '@/lib/agent/db/credential-source'
import { AppError } from '@/lib/errors'

import { linearEnabled } from '../linear/availability'
import { grantsForAccount } from '../linear/connections'
import { botMay, currentTaskOwner, ownLinearSelected } from '../linear/task-destination'
import { canSeeProject } from '../projects/access'
import { mongoProjectStore } from '../projects/store'

import { findIssueLink } from './store'
import { consentFor, taskLinks } from './sync-store'
import { findTrabalho } from './sync-trabalho'
import { viewerAccount } from './viewer'

import type { ProjectIssueLink } from './store'
import type { IssueConsent, TaskLink } from './sync-store'
import type { LinearAccessAccount } from '../linear/access'
import type { Owner } from '../linear/connections'
import type { LinearVerb } from '../linear/types'
import type { AgentConversation } from '@/lib/agent/db'
import type { WithId } from 'mongodb'

/**
 * Why nothing is written. `skip` leaves the ledger alone, `closed` settles the facts for good and
 * `pending` tries again later.
 */
// An AppError, so it passes unchanged through the Linear session it may be thrown inside.
export class SyncStop extends AppError {
  constructor(
    readonly kind: 'skip' | 'closed' | 'pending',
    code: string,
  ) {
    super(409, code, code)
  }
}

export type Ready = {
  owner: Owner
  link: ProjectIssueLink
  row: AgentConversation
  consentAt: Date
  /** The owner's answer about creating issues. */
  create: IssueConsent['create']
}

const closed = (code: string) => new SyncStop('closed', code)

async function memberWhoSees({ teamId, projectId, ownerUserId }: TaskLink) {
  const owner = await currentTaskOwner(teamId, ownerUserId).catch((error: unknown) => {
    if (error instanceof AppError) throw closed('owner_gone')
    throw error
  })
  const project = await mongoProjectStore.get(teamId, projectId)

  if (!project || !canSeeProject(project, ownerUserId)) throw closed('owner_gone')

  return owner
}

/** Everything but the account: the owner, the link, the consent and the Task itself. */
export async function checkTask(task: WithId<TaskLink>): Promise<Ready> {
  if (!linearEnabled()) throw new SyncStop('skip', 'linear_off')
  const owner = await memberWhoSees(task)
  const link = await findIssueLink(task.teamId, task.projectId)

  if (!link || !link.sync.enabled) throw new SyncStop('skip', 'sync_off')
  if (link.generation !== task.generation) throw closed('link_changed')
  const { teamId, projectId, ownerUserId: userId } = task
  const consent = await consentFor({ teamId, projectId, userId }, link.generation)

  if (!consent) throw new SyncStop('skip', 'no_consent')
  if (!consent.allowed) throw closed('consent_refused')
  const row = await findTrabalho(teamId, task.sessionId)

  if (!row || row.userId !== userId || row.mexericaProjectId !== projectId)
    throw closed('task_gone')

  return { owner, link, row, consentAt: consent.at, create: consent.create }
}

/** Whether a new issue may be made for this Task: creation is on and its owner said yes before it. */
export function mayCreate({ link, row, create }: Ready) {
  const since = link.createSince && row.createdAt <= link.createSince

  return Boolean(link.sync.createIssue && create?.allowed && row.createdAt > create.at && !since)
}

async function checkBot(owner: Owner, row: AgentConversation, account: string, verb: LinearVerb) {
  const { sessionId, userId, teamId, parentSessionId } = row
  const source = await credentialSource({ sessionId, userId, teamId, parentSessionId })
  const above = source.sessionId === sessionId ? row : (source as AgentConversation)
  const denied = () => new SyncStop('pending', 'linear_bot_not_allowed')

  if (!(await ownLinearSelected(above))) throw denied()
  // Out of its Bot, a Task gains nothing: what the Bot may do still decides, and a deleted one, nothing.
  const botId = above.avatar || above.wasBot ? above.sessionId : above.heldFromBot

  if (!botId) return
  const bot = await agentConversations().findOne({ sessionId: botId, userId, teamId })

  if (!bot || !(await botMay(bot, await grantsForAccount(owner, account), verb))) throw denied()
}

/** The owner's own account: never the team workspace, never someone else's. */
export async function authorize(
  id: WithId<TaskLink>['_id'],
  issueId: string | null,
  verb: LinearVerb,
): Promise<Ready & { task: WithId<TaskLink>; account: LinearAccessAccount }> {
  const task = await taskLinks().findOne({ _id: id })

  if (!task || task.issueId !== issueId || task.unlinked) throw new SyncStop('skip', 'task_changed')
  const ready = await checkTask(task)

  if (verb === 'create' && !mayCreate(ready)) throw new SyncStop('skip', 'no_create_consent')
  const account = await viewerAccount(ready.owner, ready.link.orgId)

  if (!account || account.source === 'workspace')
    throw new SyncStop('pending', 'linear_own_account_required')
  await checkBot(ready.owner, ready.row, account.id, verb)

  return { ...ready, task, account }
}
